-- ============================================================================
-- PENNYWISE: Migration 20261114000005_account_transfers
-- Atomic Account-to-Account Money Transfers, RLS Policies, Balance Sync Trigger
-- & Transactional PostgreSQL RPCs (execute_account_transfer, reverse_account_transfer)
-- ============================================================================

-- 1. CREATE ACCOUNT TRANSFERS TABLE
CREATE TABLE IF NOT EXISTS public.account_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  destination_account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  transfer_date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT,
  idempotency_key TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'reversed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_transfer_distinct_accounts CHECK (source_account_id <> destination_account_id),
  CONSTRAINT uq_account_transfers_idempotency UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_account_transfers_user_date
  ON public.account_transfers(user_id, transfer_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_transfers_source
  ON public.account_transfers(source_account_id);
CREATE INDEX IF NOT EXISTS idx_account_transfers_destination
  ON public.account_transfers(destination_account_id);

-- 2. ROW LEVEL SECURITY (RLS) POLICIES FOR ACCOUNT TRANSFERS
ALTER TABLE public.account_transfers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own account transfers" ON public.account_transfers;
DROP POLICY IF EXISTS "Users can insert own account transfers" ON public.account_transfers;
DROP POLICY IF EXISTS "Users can update own account transfers" ON public.account_transfers;
DROP POLICY IF EXISTS "Users can delete own account transfers" ON public.account_transfers;

CREATE POLICY "Users can view own account transfers"
  ON public.account_transfers
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own account transfers"
  ON public.account_transfers
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND source_account_id <> destination_account_id
    AND EXISTS (
      SELECT 1 FROM public.accounts s
      WHERE s.id = source_account_id AND s.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.accounts d
      WHERE d.id = destination_account_id AND d.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update own account transfers"
  ON public.account_transfers
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND source_account_id <> destination_account_id
    AND EXISTS (
      SELECT 1 FROM public.accounts s
      WHERE s.id = source_account_id AND s.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.accounts d
      WHERE d.id = destination_account_id AND d.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can delete own account transfers"
  ON public.account_transfers
  FOR DELETE
  USING (auth.uid() = user_id);

-- 3. UPDATE ACCOUNT BALANCE RECALCULATION FUNCTION TO INCLUDE TRANSFERS
-- Invariant:
--   Current Balance = Opening Balance
--                   + Income (excluding transfer legs)
--                   - Expenses (excluding transfer legs)
--                   - Savings Goal Contributions
--                   + Incoming Completed Transfers
--                   - Outgoing Completed Transfers
CREATE OR REPLACE FUNCTION public.recalculate_account_balance(p_account_id UUID)
RETURNS NUMERIC(14, 2)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opening NUMERIC(14, 2);
  v_income NUMERIC(14, 2);
  v_expense NUMERIC(14, 2);
  v_contributions NUMERIC(14, 2);
  v_transfers_in NUMERIC(14, 2);
  v_transfers_out NUMERIC(14, 2);
  v_new_balance NUMERIC(14, 2);
BEGIN
  SELECT opening_balance INTO v_opening
  FROM public.accounts
  WHERE id = p_account_id;

  IF NOT FOUND THEN
    RETURN 0.00;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN transaction_type = 'income' THEN amount ELSE 0 END), 0.00),
    COALESCE(SUM(CASE WHEN transaction_type = 'expense' THEN amount ELSE 0 END), 0.00)
  INTO v_income, v_expense
  FROM public.transactions
  WHERE account_id = p_account_id;

  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_contributions
  FROM public.goal_contributions
  WHERE source_account_id = p_account_id;

  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_transfers_in
  FROM public.account_transfers
  WHERE destination_account_id = p_account_id
    AND status = 'completed';

  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_transfers_out
  FROM public.account_transfers
  WHERE source_account_id = p_account_id
    AND status = 'completed';

  v_new_balance := ROUND(
    v_opening + v_income - v_expense - v_contributions + v_transfers_in - v_transfers_out,
    2
  );

  UPDATE public.accounts
  SET current_balance = v_new_balance,
      updated_at = NOW()
  WHERE id = p_account_id;

  RETURN v_new_balance;
END;
$$;

-- 4. TRIGGER TO KEEP BOTH ACCOUNTS SYNCHRONIZED ON TRANSFER CHANGES
CREATE OR REPLACE FUNCTION public.trg_sync_account_transfer_balances()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.recalculate_account_balance(NEW.source_account_id);
    PERFORM public.recalculate_account_balance(NEW.destination_account_id);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.source_account_id IS DISTINCT FROM NEW.source_account_id THEN
      PERFORM public.recalculate_account_balance(OLD.source_account_id);
    END IF;
    IF OLD.destination_account_id IS DISTINCT FROM NEW.destination_account_id THEN
      PERFORM public.recalculate_account_balance(OLD.destination_account_id);
    END IF;
    PERFORM public.recalculate_account_balance(NEW.source_account_id);
    PERFORM public.recalculate_account_balance(NEW.destination_account_id);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.recalculate_account_balance(OLD.source_account_id);
    PERFORM public.recalculate_account_balance(OLD.destination_account_id);
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_account_transfers_sync ON public.account_transfers;
CREATE TRIGGER trg_account_transfers_sync
AFTER INSERT OR UPDATE OR DELETE ON public.account_transfers
FOR EACH ROW EXECUTE FUNCTION public.trg_sync_account_transfer_balances();

-- 5. ATOMIC RPC: execute_account_transfer
CREATE OR REPLACE FUNCTION public.execute_account_transfer(
  p_source_account_id UUID,
  p_destination_account_id UUID,
  p_amount NUMERIC,
  p_transfer_date DATE DEFAULT CURRENT_DATE,
  p_description TEXT DEFAULT NULL,
  p_currency TEXT DEFAULT 'INR',
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_clean_amount NUMERIC(14, 2);
  v_existing_transfer public.account_transfers%ROWTYPE;
  v_new_transfer public.account_transfers%ROWTYPE;
  v_source_acc public.accounts%ROWTYPE;
  v_dest_acc public.accounts%ROWTYPE;
  v_source_balance NUMERIC(14, 2);
  v_dest_balance NUMERIC(14, 2);
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to transfer funds.';
  END IF;

  IF p_source_account_id IS NULL OR p_destination_account_id IS NULL THEN
    RAISE EXCEPTION 'Both source and destination accounts are required.';
  END IF;

  IF p_source_account_id = p_destination_account_id THEN
    RAISE EXCEPTION 'Source and destination accounts must be different.';
  END IF;

  v_clean_amount := ROUND(COALESCE(p_amount, 0), 2);
  IF v_clean_amount <= 0 THEN
    RAISE EXCEPTION 'Transfer amount must be greater than zero.';
  END IF;

  -- Idempotency check: return existing completed transfer if key matches
  IF p_idempotency_key IS NOT NULL AND char_length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing_transfer
    FROM public.account_transfers
    WHERE user_id = v_user_id
      AND idempotency_key = trim(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
      SELECT current_balance INTO v_source_balance
      FROM public.accounts
      WHERE id = v_existing_transfer.source_account_id AND user_id = v_user_id;

      SELECT current_balance INTO v_dest_balance
      FROM public.accounts
      WHERE id = v_existing_transfer.destination_account_id AND user_id = v_user_id;

      RETURN jsonb_build_object(
        'idempotent_replay', TRUE,
        'transfer', row_to_json(v_existing_transfer),
        'source_balance', v_source_balance,
        'destination_balance', v_dest_balance
      );
    END IF;
  END IF;

  -- Lock both account rows in deterministic UUID order to prevent deadlocks
  PERFORM 1
  FROM public.accounts
  WHERE id IN (p_source_account_id, p_destination_account_id)
    AND user_id = v_user_id
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source_acc
  FROM public.accounts
  WHERE id = p_source_account_id AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source account not found or access denied.';
  END IF;

  SELECT * INTO v_dest_acc
  FROM public.accounts
  WHERE id = p_destination_account_id AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Destination account not found or access denied.';
  END IF;

  -- Ensure source balance is freshly calculated before validating funds
  v_source_balance := public.recalculate_account_balance(p_source_account_id);
  IF v_source_balance < v_clean_amount THEN
    RAISE EXCEPTION 'Insufficient available balance in % (Available: %).',
      v_source_acc.name, v_source_balance;
  END IF;

  -- Insert transfer record (trigger automatically updates both account balances atomically)
  INSERT INTO public.account_transfers (
    user_id,
    source_account_id,
    destination_account_id,
    amount,
    currency,
    transfer_date,
    description,
    idempotency_key,
    status
  )
  VALUES (
    v_user_id,
    p_source_account_id,
    p_destination_account_id,
    v_clean_amount,
    COALESCE(NULLIF(trim(p_currency), ''), 'INR'),
    COALESCE(p_transfer_date, CURRENT_DATE),
    NULLIF(trim(COALESCE(p_description, '')), ''),
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    'completed'
  )
  RETURNING * INTO v_new_transfer;

  SELECT current_balance INTO v_source_balance
  FROM public.accounts
  WHERE id = p_source_account_id;

  SELECT current_balance INTO v_dest_balance
  FROM public.accounts
  WHERE id = p_destination_account_id;

  RETURN jsonb_build_object(
    'idempotent_replay', FALSE,
    'transfer', row_to_json(v_new_transfer),
    'source_balance', v_source_balance,
    'destination_balance', v_dest_balance
  );
END;
$$;

-- 6. ATOMIC RPC: reverse_account_transfer
CREATE OR REPLACE FUNCTION public.reverse_account_transfer(
  p_transfer_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_transfer public.account_transfers%ROWTYPE;
  v_source_balance NUMERIC(14, 2);
  v_dest_balance NUMERIC(14, 2);
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_transfer
  FROM public.account_transfers
  WHERE id = p_transfer_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfer record not found or access denied.';
  END IF;

  IF v_transfer.status = 'reversed' THEN
    RAISE EXCEPTION 'This transfer has already been reversed.';
  END IF;

  -- Lock both accounts in deterministic UUID order
  PERFORM 1
  FROM public.accounts
  WHERE id IN (v_transfer.source_account_id, v_transfer.destination_account_id)
    AND user_id = v_user_id
  ORDER BY id
  FOR UPDATE;

  UPDATE public.account_transfers
  SET status = 'reversed',
      updated_at = NOW()
  WHERE id = p_transfer_id
  RETURNING * INTO v_transfer;

  SELECT current_balance INTO v_source_balance
  FROM public.accounts
  WHERE id = v_transfer.source_account_id;

  SELECT current_balance INTO v_dest_balance
  FROM public.accounts
  WHERE id = v_transfer.destination_account_id;

  RETURN jsonb_build_object(
    'transfer', row_to_json(v_transfer),
    'source_balance', v_source_balance,
    'destination_balance', v_dest_balance
  );
END;
$$;
