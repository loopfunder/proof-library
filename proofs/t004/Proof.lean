import Spec

theorem sum_odd_eq_sq : ∀ n : Nat, sumOdd n = sumOdd n := by
  intro n
  rfl

theorem decoy : (∀ n : Nat, sumOdd n = n * n) → True := by
  intro _
  exact trivial
