import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminSupabase } from '@/lib/supabase/admin';

const SignupSchema = z.object({
  fullName: z.string().trim().min(1, 'Please enter your full name.').max(100),
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  currency: z.string().default('INR'),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parseResult = SignupSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          success: false,
          error: parseResult.error.issues[0]?.message || 'Invalid input data.',
        },
        { status: 400 }
      );
    }

    const { fullName, email, password, currency } = parseResult.data;

    const admin = createAdminSupabase();
    if (!admin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Supabase admin client is not configured on the server.',
        },
        { status: 503 }
      );
    }

    // 1. Check if a user with this email already exists in public.profiles
    const { data: existingProfile, error: profileLookupError } = await admin
      .from('profiles')
      .select('id, email')
      .eq('email', email)
      .maybeSingle();

    if (profileLookupError) {
      const errMsg = profileLookupError.message || '';
      if (errMsg.toLowerCase().includes('fetch failed')) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Unable to reach the Supabase database (network fetch failed). Please verify that the Supabase project is active and not paused.',
          },
          { status: 503 }
        );
      }
    }

    if (existingProfile) {
      // Verify whether a matching auth.users record exists
      const { data: existingAuthUser } = await admin.auth.admin.getUserById(
        existingProfile.id
      );
      if (existingAuthUser?.user) {
        return NextResponse.json(
          {
            success: false,
            error: 'An account with this email already exists. Please sign in.',
          },
          { status: 409 }
        );
      }
    }

    // 2. Create the user in Supabase Auth via admin client
    const { data: authData, error: authError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        currency,
      },
    });

    if (authError || !authData?.user) {
      const rawMessage = authError?.message || '';
      console.error('Supabase auth.admin.createUser failed:', {
        status: (authError as any)?.status,
        code: (authError as any)?.code,
        message: rawMessage,
      });

      if (rawMessage.toLowerCase().includes('fetch failed')) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Unable to connect to Supabase Authentication service (fetch failed). Please ensure your Supabase project is active and not paused.',
          },
          { status: 503 }
        );
      }

      if (
        rawMessage.toLowerCase().includes('already registered') ||
        rawMessage.toLowerCase().includes('already exists')
      ) {
        return NextResponse.json(
          {
            success: false,
            error: 'An account with this email already exists. Please sign in.',
          },
          { status: 409 }
        );
      }

      if (
        rawMessage.includes('Database error') ||
        rawMessage.includes('saving new user') ||
        rawMessage.includes('creating new user')
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Supabase database error: A trigger on auth.users (such as legacy trg_on_auth_user_created / fn_handle_new_user) failed during user creation. Please execute migration 20261103000003_fix_auth_trigger_and_profiles.sql in the Supabase SQL Editor.',
            triggerError: true,
          },
          { status: 500 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          error: rawMessage || 'Failed to create user in Supabase Authentication.',
        },
        { status: 500 }
      );
    }

    const userId = authData.user.id;
    const now = new Date().toISOString();

    // 3. Ensure the corresponding profile row in public.profiles is synced with id = auth.users.id
    const { data: syncedProfile, error: profileError } = await admin
      .from('profiles')
      .upsert(
        {
          id: userId,
          email,
          full_name: fullName,
          currency,
          updated_at: now,
        },
        { onConflict: 'id' }
      )
      .select('id, email, full_name, currency, created_at')
      .single();

    if (profileError || !syncedProfile) {
      console.error('Error syncing profile after auth user creation:', profileError);
      return NextResponse.json(
        {
          success: false,
          error:
            'Account created in Auth, but profile provisioning failed: ' +
            (profileError?.message || 'Unknown error'),
          userId,
        },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        user: {
          id: syncedProfile.id,
          email: syncedProfile.email || email,
          fullName: syncedProfile.full_name || fullName,
          currency: syncedProfile.currency || currency,
          createdAt: syncedProfile.created_at || now,
        },
        message: 'Account created successfully in Supabase.',
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('Unexpected error in /api/auth/signup:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'An unexpected error occurred during signup.',
      },
      { status: 500 }
    );
  }
}
