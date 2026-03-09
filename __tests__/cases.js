// cases.js
export const cases = [
    // target rewriting
    './test-cases/target-rewriting/test-case-1', // ontology: A -> B, A(a)          targetClass:B
    './test-cases/target-rewriting/test-case-2', // ontology: A->B, B-> C, A(a)     targetClass:C
    './test-cases/target-rewriting/test-case-3', // ontology: A and B -> C, A(a), B(a)      targetClass:C
    './test-cases/target-rewriting/test-case-4', // ontology: A and B and C -> D, A(a), B(a), C(a)      targetClass:D
    './test-cases/target-rewriting/test-case-5', // ontology: exists r.A -> B, r(a,b), B(a)         targetClass:B
    './test-cases/target-rewriting/test-case-6', // ontology: {a} -> A              targetClass: B

    // existentials on the right - > disallowed
    // './test-cases/target-rewriting/test-case-7',  // ontology A -> exists s.{b}      targetSubjectsOf: s
    
    './test-cases/target-rewriting/test-case-8', // ontology dom(r) -> A, s(a,b)      targetClass: A
    './test-cases/target-rewriting/test-case-9', // ontology ran(r) -> A, s(a,b)      targetClass: A
    // TODO
    './test-cases/target-rewriting/test-case-10', // ontology: A -> B, A and B and C -> D,     targetclass:D 
    './test-cases/target-rewriting/test-case-11', // ontology: A -> B, B and A and C -> D,     targetclass:D 
    //'./test-cases/target-rewriting/test-case-12', // ontology: b -> exists p.a, ran(p) -> A,     targetclass:A 

    './test-cases/constraint/constraint-1', // ontology: q -> p; shapes: s <- ∃p.⊤;  target: s: B; abox:  B(a), q(a,b)
    './test-cases/constraint/constraint-2', // ontology: q -> p; shapes: s <- ∃(^p).⊤;  target: s: B; abox:  B(a), q(a,b)
    './test-cases/constraint/constraint-3', // ontology: q ∘ p ⊑ p; shapes: s <- ∃p.⊤;  target: s: B; abox:  B(a), q(a,b)
    './test-cases/constraint/constraint-4', // ontology: q ∘ p ⊑ p; shapes: s <- ∃(^p).⊤;  target: s: B; abox:  B(a), q(a,b)
]
