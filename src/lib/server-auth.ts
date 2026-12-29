import 'server-only';
import { createServerSupabase, extractBearerToken } from './supabase/server';
export interface CurrentServerUser {
  id: string;
  email: string;
  fullName: string;
  currency: string;
  isDevUser: boolean;
}


type Client = NonNullable<Awaited<ReturnType<typeof createServerSupabase>>>;
type Session = {user: CurrentServerUser; supabase: Client};

async function resolveUser(supabase: Client): Promise<Session | null> {
  const token = await extractBearerToken();
  const { data: { user }, error } = await supabase.auth.getUser(token ?? undefined);
  if (error || !user?.email_confirmed_at || !user.email) return null;
  const { data: profile, error: profileError } = await supabase.from('profiles')
    .select('full_name,currency').eq('id', user.id).maybeSingle();
  if (profileError) throw profileError;
  const fullName = profile?.full_name || user.user_metadata?.full_name || user.email.split('@')[0];
  const currency = profile?.currency || user.user_metadata?.currency || 'INR';
  if (!profile) {
    const result = await supabase.from('profiles').upsert({
      id: user.id, full_name: fullName, currency, email: user.email,
    });
    if (result.error) throw result.error;
  }
  return { supabase, user: { id: user.id, email: user.email, fullName, currency, isDevUser: false } };
}

export async function getEffectiveServerUser() {
  const client = await createServerSupabase();
  return client ? resolveUser(client) : null;
}

export type AuthResult = ({ success: true } & Session) |
  { success: false; status: 401 | 503; error: string };

export async function requireAuthUser(): Promise<AuthResult> {
  try {
    const session = await getEffectiveServerUser();
    if (session) return {success: true, ...session};
    return {success: false, status: 401, error: 'Please sign in.'};
  } catch {
    return {success: false, status: 503, error: 'Account service unavailable.'};
  }
}
