-- Proof Library Seed t001: Triangular Number Sum Formula
-- Pure Lean 4.14.0 (Init only), zero sorry, zero classical axioms.

def sumFirst : Nat -> Nat
  | 0 => 0
  | n + 1 => sumFirst n + (n + 1)

theorem triangular_sum : ∀ n : Nat, 2 * sumFirst n = n * (n + 1) := by
  intro n
  induction n with
  | zero =>
    rfl
  | succ k ih =>
    simp only [sumFirst, Nat.mul_add]
    rw [ih]
    have h1 : k * (k + 1) + 2 * (k + 1) = (k + 2) * (k + 1) := by
      rw [Nat.add_mul]
    rw [h1, Nat.mul_comm (k + 2) (k + 1)]
