-- ============================================================================
-- PENNYWISE: Separate Income Categories (Salary, Freelance, Investments,
--            Refund, Cash Deposit, Other Income)
-- Non-destructive migration: seeds canonical income categories and preserves
-- all existing transactions in public.transactions.
-- ============================================================================

INSERT INTO public.expense_categories (slug, name, category_type, icon, color, is_system)
VALUES
  ('salary', 'Salary', 'income', 'briefcase', '#2E7D32', TRUE),
  ('freelance', 'Freelance', 'income', 'laptop', '#4E8752', TRUE),
  ('investments', 'Investments', 'income', 'trending-up', '#3A7D6C', TRUE),
  ('refund', 'Refund', 'income', 'rotate-ccw', '#689F38', TRUE),
  ('cash-deposit', 'Cash Deposit', 'income', 'banknote', '#2E6B4E', TRUE),
  ('other-income', 'Other Income', 'income', 'arrow-down-left', '#558B2F', TRUE)
ON CONFLICT DO NOTHING;
