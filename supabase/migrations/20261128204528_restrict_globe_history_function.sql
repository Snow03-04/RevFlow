-- Hosted Supabase projects can grant EXECUTE to these roles through default
-- privileges, separately from PUBLIC. The trigger is internal to order writes.
revoke all on function public.preserve_globe_payment_history() from anon, authenticated;
