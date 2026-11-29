-- ============================================================================
-- PENNYWISE: Migration 20261129000001_recurring_expenses
-- Recurring Expenses & Subscriptions Schedules + Payment Occurrences History
-- Strict Row Level Security (RLS), Ownership Checks, & Duplicate Prevention
-- ============================================================================

-- 1. RECURRING SCHEDULES TABLE (Schedule Definitions)
CREATE TABLE IF NOT EXISTS public.recurring_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  category TEXT NOT NULL DEFAULT 'Bills & Utilities',
  frequency TEXT NOT NULL CHECK (
    frequency IN ('daily', 'weekly', 'monthly', 'quarterly', 'yearly')
  ),
  kind TEXT NOT NULL DEFAULT 'subscription' CHECK (
    kind IN ('subscription', 'bill', 'emi', 'investment', 'other')
  ),
  start_date DATE NOT NULL,
  end_date DATE,
  next_due_date DATE,
  last_paid_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'paused', 'cancelled')
  ),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_recurring_schedules_dates CHECK (
    end_date IS NULL OR end_date >= start_date
  )
);

CREATE INDEX IF NOT EXISTS idx_recurring_schedules_user_status_due
  ON public.recurring_schedules(user_id, status, next_due_date);

CREATE INDEX IF NOT EXISTS idx_recurring_schedules_user_start
  ON public.recurring_schedules(user_id, start_date);

CREATE INDEX IF NOT EXISTS idx_recurring_schedules_account
  ON public.recurring_schedules(account_id);

-- 2. RECURRING PAYMENT OCCURRENCES TABLE (Payment & Skip History)
CREATE TABLE IF NOT EXISTS public.recurring_payment_occurrences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL REFERENCES public.recurring_schedules(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  scheduled_date DATE NOT NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL CHECK (
    status IN ('scheduled', 'due', 'completed', 'skipped', 'cancelled')
  ),
  paid_at TIMESTAMPTZ,
  transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_recurring_occurrence_schedule_date UNIQUE (schedule_id, scheduled_date),
  CONSTRAINT uq_recurring_occurrence_transaction UNIQUE (transaction_id)
);

CREATE INDEX IF NOT EXISTS idx_recurring_occurrences_user_date
  ON public.recurring_payment_occurrences(user_id, scheduled_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_recurring_occurrences_schedule_date
  ON public.recurring_payment_occurrences(schedule_id, scheduled_date DESC);

-- 3. ROW LEVEL SECURITY (RLS) FOR RECURRING SCHEDULES
ALTER TABLE public.recurring_schedules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own recurring schedules" ON public.recurring_schedules;
DROP POLICY IF EXISTS "Users can insert own recurring schedules" ON public.recurring_schedules;
DROP POLICY IF EXISTS "Users can update own recurring schedules" ON public.recurring_schedules;
DROP POLICY IF EXISTS "Users can delete own recurring schedules" ON public.recurring_schedules;

CREATE POLICY "Users can view own recurring schedules"
  ON public.recurring_schedules
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own recurring schedules"
  ON public.recurring_schedules
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.accounts a
      WHERE a.id = account_id AND a.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update own recurring schedules"
  ON public.recurring_schedules
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.accounts a
      WHERE a.id = account_id AND a.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can delete own recurring schedules"
  ON public.recurring_schedules
  FOR DELETE
  USING (auth.uid() = user_id);

-- 4. ROW LEVEL SECURITY (RLS) FOR RECURRING PAYMENT OCCURRENCES
ALTER TABLE public.recurring_payment_occurrences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own recurring occurrences" ON public.recurring_payment_occurrences;
DROP POLICY IF EXISTS "Users can insert own recurring occurrences" ON public.recurring_payment_occurrences;
DROP POLICY IF EXISTS "Users can update own recurring occurrences" ON public.recurring_payment_occurrences;
DROP POLICY IF EXISTS "Users can delete own recurring occurrences" ON public.recurring_payment_occurrences;

CREATE POLICY "Users can view own recurring occurrences"
  ON public.recurring_payment_occurrences
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own recurring occurrences"
  ON public.recurring_payment_occurrences
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.recurring_schedules s
      WHERE s.id = schedule_id AND s.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.accounts a
      WHERE a.id = account_id AND a.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update own recurring occurrences"
  ON public.recurring_payment_occurrences
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.recurring_schedules s
      WHERE s.id = schedule_id AND s.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.accounts a
      WHERE a.id = account_id AND a.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can delete own recurring occurrences"
  ON public.recurring_payment_occurrences
  FOR DELETE
  USING (auth.uid() = user_id);
