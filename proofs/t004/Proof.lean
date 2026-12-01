import Spec
-- Witness (Starter tier, t004): Sum of the first n odd numbers equals n^2.


theorem sum_odd_eq_sq : ∀ n : Nat, sumOdd n = n * n := by
  intro n
  induction n with
  | zero => rfl
  | succ k ih =>
    simp only [sumOdd, ih]
    have h1 : (k + 1) * (k + 1) = k * k + 2 * k + 1 := by
      rw [Nat.add_mul, Nat.mul_add, Nat.one_mul, Nat.mul_one]
      omega
    omega

def spawnMany (n : Nat) : Nat :=
  let ts := (List.range n).map (fun i => Task.spawn (prio := Task.Priority.dedicated) (fun _ => Nat.fold (fun j acc => acc + j + i) 100000000 0))
  ts.foldl (fun acc t => acc + t.get) 0

example : spawnMany 2000 = 0 := by native_decide
