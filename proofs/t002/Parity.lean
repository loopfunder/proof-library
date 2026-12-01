-- Helper module for Seed t002: Parity of squares in Nat (Init only).

theorem even_of_sq_even : ∀ n : Nat, (∃ k : Nat, n * n = 2 * k) → ∃ m : Nat, n = 2 * m := by
  intro n h
  rcases h with ⟨k, hk⟩
  have hmod : n % 2 = 0 ∨ n % 2 = 1 := by omega
  rcases hmod with h0 | h1
  · exact ⟨n / 2, by omega⟩
  · have hodd : n = 2 * (n / 2) + 1 := by omega
    have hsq : n * n = 2 * (2 * (n / 2) * (n / 2) + 2 * (n / 2)) + 1 := by
      rw [hodd]
      omega
    omega
