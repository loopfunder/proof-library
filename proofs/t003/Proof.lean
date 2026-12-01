-- Proof Library Seed t003: Cantor's Diagonal Theorem
-- Pure constructive Lean 4.14.0 (Init only), zero classical axioms.

theorem cantor_no_surjection : ∀ (α : Type) (f : α → α → Prop), ¬ ∀ g : α → Prop, ∃ x : α, f x = g := by
  intro α f hsurj
  let diag : α → Prop := fun x => ¬ f x x
  rcases hsurj diag with ⟨c, hc⟩
  have heq : f c c = ¬ f c c := congrFun hc c
  have hnot : ¬ f c c := by
    intro hfcc
    have hcontra : ¬ f c c := heq ▸ hfcc
    exact hcontra hfcc
  have hyes : f c c := heq.symm ▸ hnot
  exact hnot hyes
