import Spec
-- Proof Library Seed t001: Triangular Number Sum Formula
-- Pure Lean 4.14.0 (Init only), zero sorry, zero classical axioms.


theorem triangular_sum : ∀ n : Nat, 2 * sumFirst n = n * (n + 1) := by
  intro n
  induction n with
  | zero =>
    rfl
  | succ k ih =>
    simp only [sumFirst, Nat.mul_add, Nat.add_mul, Nat.mul_one, Nat.one_mul] at ih ⊢
    omega
