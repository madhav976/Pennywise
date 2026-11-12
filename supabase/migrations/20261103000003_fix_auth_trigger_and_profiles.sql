-- ============================================================================
-- PENNYWISE: Migration 20261103000003_fix_auth_trigger_and_profiles
--
-- ROOT CAUSE FIXED:
-- 1. An earlier migration (20261102000001_finance_schema.sql) created a trigger
--    named `trg_on_auth_user_created` on `auth.users` calling `public.fn_handle_new_user()`.
--    That legacy function attempted to insert into columns `preferred_currency` and
--    `timezone` on `public.profiles`, which do not exist in the Pennywise schema
--    (`id, email, full_name, currency, created_at, updated_at`).
-- 2. Previous cleanup scripts only dropped `on_auth_user_created` and `public.handle_new_user()`,
--    leaving `trg_on_auth_user_created` and `public.fn_handle_new_user()` active on `auth.users`
--    and causing every new user signup to fail with HTTP 500 ("Database error creating new user").
-- 3. Recreating public tables stripped table-level GRANT privileges for `authenticated`
--    and `supabase_auth_admin`.
-- ============================================================================

-- 1. DROP ALL CUSTOM / LEGACY TRIGGERS ON auth.users
DROP TRIGGER IF EXISTS trg_on_auth_user_created ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tgname
    FROM pg_trigger
    WHERE tgrelid = 'auth.users'::regclass
      AND NOT tgisinternal
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON auth.users;', r.tgname);
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS public.fn_handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;

-- 2. ENSURE public.profiles TABLE STRUCTURE MATCHES PENNYWISE SCHEMA
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY,
  email TEXT,
  full_name TEXT NOT NULL DEFAULT 'Pennywise User',
  currency TEXT NOT NULL DEFAULT 'INR',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. CREATE SINGLE, IDEMPOTENT, FAIL-SAFE PROFILE PROVISIONING TRIGGER FUNCTION
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_full_name TEXT;
  v_currency TEXT;
BEGIN
  v_full_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Pennywise User'
  );

  v_currency := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'currency'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'preferred_currency'), ''),
    'INR'
  );

  INSERT INTO public.profiles (id, email, full_name, currency, created_at, updated_at)
  VALUES (NEW.id, NEW.email, v_full_name, v_currency, NOW(), NOW())
  ON CONFLICT (id) DO UPDATE
  SET email = COALESCE(EXCLUDED.email, public.profiles.email),
      full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
      currency = COALESCE(NULLIF(EXCLUDED.currency, ''), public.profiles.currency),
      updated_at = NOW();

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Log warning to PostgreSQL logs but never abort auth.users registration
  RAISE WARNING 'handle_new_user trigger warning for user %: % (SQLSTATE %)', NEW.id, SQLERRM, SQLSTATE;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;

-- 4. ATTACH SINGLE TRIGGER TO auth.users
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 5. BACKFILL PROFILES FOR ANY EXISTING auth.users MISSING A PROFILE
INSERT INTO public.profiles (id, email, full_name, currency, created_at, updated_at)
SELECT
  u.id,
  u.email,
  COALESCE(
    NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(u.raw_user_meta_data->>'name'), ''),
    NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
    'Pennywise User'
  ),
  COALESCE(
    NULLIF(TRIM(u.raw_user_meta_data->>'currency'), ''),
    'INR'
  ),
  COALESCE(u.created_at, NOW()),
  NOW()
FROM auth.users u
WHERE NOT EXISTS (
  SELECT 1 FROM public.profiles p WHERE p.id = u.id
)
ON CONFLICT (id) DO NOTHING;

-- 6. CONFIGURE ROW LEVEL SECURITY ON public.profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Service role full access to profiles" ON public.profiles;

CREATE POLICY "Users can view own profile" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Service role full access to profiles" ON public.profiles
  FOR ALL TO postgres, service_role, supabase_auth_admin
  USING (true)
  WITH CHECK (true);

-- 7. RESTORE SCHEMA AND TABLE PERMISSIONS ACROSS ALL PENNYWISE TABLES
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role, supabase_auth_admin;

GRANT EXECUTE ON FUNCTION public.handle_new_user() TO postgres, service_role, supabase_auth_admin;

REVOKE ALL ON TABLE
  public.profiles,
  public.accounts,
  public.transactions,
  public.savings_goals,
  public.goal_contributions,
  public.recurring_contributions,
  public.receipts,
  public.receipt_items
FROM anon;

GRANT ALL ON TABLE
  public.profiles,
  public.accounts,
  public.transactions,
  public.savings_goals,
  public.goal_contributions,
  public.recurring_contributions,
  public.receipts,
  public.receipt_items,
  public.expense_categories
TO postgres, authenticated, service_role, supabase_auth_admin;

GRANT SELECT ON TABLE public.expense_categories TO anon;
