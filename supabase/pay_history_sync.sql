BEGIN;

ALTER TABLE public.pay_history
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS client_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS pay_history_user_client_id_idx
  ON public.pay_history (user_id, client_id);

ALTER TABLE public.pay_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read their estimates" ON public.pay_history
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can create their estimates" ON public.pay_history
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their estimates" ON public.pay_history
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their estimates" ON public.pay_history
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pay_history TO authenticated;

COMMIT;
