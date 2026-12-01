-- Proof Library Seed t002: Irrationality of the Square Root of Two
-- Multi-file bundle demonstrating sibling helper import (Parity.lean).
import Parity

theorem sqrt_two_irrational : ∀ a b : Nat, a * a = 2 * (b * b) → b = 0 := by
  intro a b
  induction b using Nat.strongRecOn generalizing a with
  | ind b ih =>
    intro hab
    cases b with
    | zero => rfl
    | succ b' =>
      have ha_even : ∃ m : Nat, a = 2 * m := even_of_sq_even a ⟨(b' + 1) * (b' + 1), hab⟩
      rcases ha_even with ⟨a', ha'⟩
      have hsub : (b' + 1) * (b' + 1) = 2 * (a' * a') := by
        rw [ha'] at hab
        have hmul : 2 * a' * (2 * a') = 2 * (2 * (a' * a')) := by
          ac_rfl
        omega
      have hb_even : ∃ k : Nat, b' + 1 = 2 * k := even_of_sq_even (b' + 1) ⟨a' * a', hsub⟩
      rcases hb_even with ⟨k, hk⟩
      have hk_lt : k < b' + 1 := by omega
      have hdesc : a' * a' = 2 * (k * k) := by
        rw [hk] at hsub
        have hmul : 2 * k * (2 * k) = 2 * (2 * (k * k)) := by
          ac_rfl
        omega
      have hk0 : k = 0 := ih k hk_lt a' hdesc
      omega
