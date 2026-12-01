-- Helper module for Seed t002: Parity of squares in Nat (Init only).

theorem even_of_sq_even : ∀ n : Nat, (∃ k : Nat, n * n = 2 * k) → ∃ m : Nat, n = 2 * m := by
  intro n h
  rcases h with ⟨k, hk⟩
  refine ⟨n / 2, ?_⟩
  have hmod := Nat.mul_mod n n 2
  rw [hk] at hmod
  have h2 : n % 2 = 0 ∨ n % 2 = 1 := by omega
  rcases h2 with h0 | h1
  · omega
  · rw [h1] at hmod
    simp at hmod
