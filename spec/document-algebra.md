# Character and Document Layout Algebra

[English](./document-algebra.md) | [日本語](./document-algebra.ja.md) | [Index](./README.md)

## Status and purpose

This is a design proposal for adding and subtracting positioned characters and
documents. It draws on the attached proposal “文字列・文書の代数的構成に関する試案”
for finite-support maps, overstriking, position shifts, and separation of
rendering. The mathematical model defined here is unimplemented; it adds no
value API, interchange format, grammar, or Matra Program evaluation rules.

This **layout algebra** is distinct from the existing
[document Morphion](./data-model.md#morphion-correspondence). The latter is a
node-local structure for reconstructing tag, children, and props; the former is
an algebraic combination of positions and content. Neither is identical to
expression [`MorphionForm`](../packages/math/README.md#morphion). Automatic
conversions or identical operations among the three are not assumed.

## Finite-support layout values

Let the set of positions `P` be an additive group and `Σ` the set of content
kinds. For example, `P` can be integer coordinates `Z`, `Z²`, or `Z³`. Real
coordinates are also mathematically conceivable, but a finite implementation,
interchange representation, and coordinate equality need separate definitions.

Let the coefficient group `A` be the free abelian group on `Σ`, and a layout
value `D` be a finite-support map:

```text
A = Z^(Σ)          # finite-support maps from Σ to integers
D = P -> A         # finite-support maps from P to A
```

Finite support means finitely many positions and content kinds have nonzero
coefficients. Each `(position, content)` has an integer multiplicity that can
be positive, negative, or zero. Distinct content need not be the same generator
even when it looks the same. A vacant position has a zero coefficient, a space
character is content in `Σ`, and the empty layout value is zero everywhere.
A position containing a space is not vacant.

In one dimension, let `u` shift right by one unit and let each character denote
the corresponding generator. Here `_` is explanatory notation for a vacancy,
not a space character:

```text
abc = a + b*u + c*u²
a_c = a + c*u²
a + a = 2*a
a + b = a and b overstruck at the same position
```

Trailing vacancies have zero coefficients and do not occur in the value, so
`abc` and `abc__` are equal. A leading vacancy changes the positions that
follow, so `abc` and `_abc` differ. This is layout equality, not equality of
document AST children or properties.

## Addition, subtraction, and translation

Addition sums integer coefficients at each position and content; subtraction
adds negative coefficients. Zero coefficients are removed from the finite
support. The empty layout value is the additive identity. Addition is
associative and commutative, and every value has an additive inverse. These laws
apply to layout values, not rendered output.

```text
ab + u²*cd = abcd
a + u²*b = a_b
(a + a) - a = a
a - a = empty layout value
```

The first example shifts the latter value before overlaying it; addition itself
is not concatenation. Content and multiplicities at overlapping positions are
retained. Subtracting absent content is also defined and leaves a negative
multiplicity. Display of negative multiplicities needs a separate definition.

For each `p ∈ P`, define a position basis `E(p)` such that `E(p)*D` translates
all content positions by `p`:

```text
E(0)*D = D
E(p)*E(q) = E(p + q)
E(-p)*(E(p)*D) = D
E(p)*(D1 + D2) = E(p)*D1 + E(p)*D2
```

With `u = E(1)`, `u*abc = _abc`. Translation by `E(-p)` is an inverse shift,
not division of an arbitrary document by another document.

## Boundaries of multiplication, division, and erasure

Multiplication of two general layout values is not determined by this model
alone: the product of content generators is unspecified. Even if convolution
is adopted, coefficient multiplication, its result type, zero and identity,
and distributive laws need separate definitions. Division by an arbitrary
layout value is likewise undefined. With integer coefficients, for example,
`a / 2` is outside this model. These boundaries do not mean the operations are
impossible; they prevent guessing their meaning and closure.

One possible extension replaces the free abelian coefficient group `A` with the
commutative polynomial ring `Z[Σ]` and defines multiplication by convolution
over positions. Then `a*b` is a formal product of the characters `a` and `b`,
distinct from the string `ab` and the overlay `a + b`. The multiplicative
identity coefficient `1` is also distinct from a character. Original layout
values embed as degree-one coefficients, but products are generally not closed
in the original type. General nonzero values need not have inverses; for
example, representing `a/2` requires a further extension of the coefficient
domain. This is a candidate, not an adopted specification.

Cancellation by subtraction differs from erasing a specified position's
coefficient. Writing a space is also not erasure. Inputs, results, and laws for
local erasure, overwrite, and concatenation remain to be specified.

## Structure, rendering, and operation history

In the existing document Morphion, terms containing `0`, `false`, `null`, or an
empty string are present structure. A zero coefficient in the layout algebra
means absence. For example, representing the document value `0` in a layout
requires encoding it as distinguishable content rather than collapsing it into
the algebraic zero. The mapping between AST positions and layout coordinates
and lossless round trips are unspecified. A layout value alone must not be
assumed to reconstruct AST tags, properties, or ordering.

Layout values are distinct from displayed results. How to display overstrike
multiplicities, negative multiplicities, or overlapping layers is a renderer
contract. A projection that ignores the layer coordinate brings coefficients at
different positions to the same position and adds them. Projection and
rendering generally lose information and need not be invertible.

An operation sequence that adds characters and moves a cursor can construct a
layout value, but its result need not uniquely reconstruct the history.
Composition of translations, position resets such as CR, movement by BS, and
deletion are distinct. Concrete state transitions and equivalence of control
operations remain future work.

## Future validation

An implementation should verify at least:

- Commutativity and associativity of addition, zero, inverses, and composition
  and distributivity of translations.
- Distinctions between `a + a` and `a`, space and vacancy, positive and negative
  multiplicity, and leading and trailing vacancies.
- Coefficient aggregation and information loss when projecting dimensions or
  layers.
- Conversion boundaries with existing document ASTs and expression
  MorphionForm; do not silently perform undefined conversions.
- Representation limits for finite support, coordinates, and coefficients;
  unsupported inputs, precision, interchange rejection, and diagnostics.
