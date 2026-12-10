# Morphion Value Contract

[English](./morphion-values.md) | [日本語](./morphion-values.ja.md) | [Index](./README.md)

## Status and scope

This document specifies a contract for future APIs that manipulate Morphion values.
It distinguishes current document Morphion from expression MorphionForm. Their
relationship to the candidate families below is not yet defined. The document node direction below is now applied by the
[grammar](./grammar.md) and [data model](./data-model.md), as a breaking v0.x change.
The native compiler ABI and candidate numeric families remain unchanged.
It does not claim that all validation, equality, interchange, and
manipulation APIs below exist.

See the [Data Model](./data-model.md#morphion-correspondence) for the existing
document correspondence and conversions, and
[Matra Math](../packages/math/README.md#morphion) for current expression
MorphionForm generation. If they differ from this future API contract, those
current documents govern the behavior of the existing APIs.
The term-array representation used by the current `astToMorphion()` and
`morphionToAST()` APIs is unchanged. JavaScript API representation and Matra
Program surface syntax are separate design concerns. A future Matra Program API
should allow concise value manipulation without requiring direct Map operations
or JSON parsing. If canonical JSON text is defined, it is an interchange format
only, not the Morphion value used by JavaScript APIs or Matra Programs.

## Candidate Morphion families

One proposal distinguishes Morphion kinds by the value domain used for
addresses. Each kind is expected to define address operations in addition to
its address domain. Address operations and operations on Morphion as a finite
mapping are separate layers; Morphion operations are not implicitly derived
from the address operations. The names and classification below are
provisional. Exact address representations, Morphion-level operations and
their laws, and the relationship to current document Morphion and expression
MorphionForm are not yet defined. The initial Morphion-level scope is limited
to structural operations such as construction, validation, equality, lookup,
and replacement; algebraic map operations such as pointwise operations and
convolution are excluded. Address operations are intended to follow the
standard algebraic structure of each number system below. Here, a domain means
the set of values allowed as addresses; whether it has field axioms is
determined separately by its algebraic structure.

| Address domain | Candidate kind |
| --- | --- |
| Integers | Integer-domain Morphion — Polynarion |
| Gaussian integers | Gaussian-integer-domain Morphion — Gridarion |
| Real numbers | Real-domain Morphion — Linearion |
| Complex numbers | Complex-domain Morphion — Planarion |
| Unspecified generic domain | Generic Morphion — Generion |

The abstract address operations are intended to follow the standard algebraic
structure of each value domain. Polynarion corresponds to the ring of
integers, Gridarion to the Gaussian integer ring, Linearion to the real field,
and Planarion to the complex field. General division is not closed within the
integer and Gaussian integer domains; division in the real and complex fields
is defined only for nonzero divisors. The algebraic structure of Generion is
unspecified. These address operations do not by themselves define operations
on Morphion as a finite mapping. These operations belong to the abstract
mathematical model; the initial APIs do not execute address arithmetic. The
initial API scope is limited to structural operations such as construction,
validation, equality, lookup, and replacement. Implementing address arithmetic
using IEEE 754 or MathJSON is deferred.

“Generic” does not mean that arbitrary JavaScript values are valid addresses.
Each kind still needs its own address constraints, equality, normalization,
and interchange rules. Morphion-level operations must be defined separately.
Any future pointwise or convolution operations need explicit semantics and
coefficient operations.

The mathematical models for real- and complex-domain Morphions are the
mathematical real and complex numbers. A practical initial representation may
use finite IEEE 754 values. For complex numbers, one candidate is to represent
the real and imaginary components as finite IEEE 754 values. This does not
represent all mathematical real or complex numbers. Support for exact MathJSON
values is desirable, but equality-preserving normalization for interchange is
undecided. If both IEEE 754 and exact
MathJSON values are accepted, they are distinct address key kinds even when
they represent the same mathematical value. Equality between exact MathJSON
addresses is structural equality of the MathJSON representation, not inferred
mathematical equivalence. Candidates are limited to forms that MathJSON
defines as exact numeric values; arbitrary MathJSON expressions are excluded.
The initial direction for exact addresses is described under
[future exact numeric addresses](#future-exact-numeric-addresses). Concrete
encoding and validation conditions for finite real and complex values remain
undecided.

One candidate is to limit the initial practical representation for Polynarion
to JavaScript safe integers and represent
Gridarion values with Gaussian integers whose components are in that range.
This does not represent all integers or Gaussian integers; BigInt and MathJSON
extensions are not specified. Handling operations whose results exceed these
ranges is also undecided. No tolerance-based address equality is specified.

## Common requirements

- A value's Morphion kind MUST be distinguishable. Different kinds, including
  document Morphion and expression MorphionForm, MUST NOT be implicitly
  interpreted as one another.
- A value MUST be finite and MUST NOT contain cycles. Numbers MUST be finite.
  Functions, `undefined`, big integers, and other non-JSON values are excluded.
- Construction, conversion, and manipulation MUST explicitly reject invalid
  inputs. They MUST NOT silently discard terms or repair invalid values.
- APIs returning values MUST NOT mutate caller inputs. Mutating a returned value
  MUST NOT mutate an input or another independent result. Internal sharing is
  permitted only when it preserves this behavior.
- Morphion values SHOULD be treated as immutable values. When accepting a
  mutable JavaScript representation, APIs SHOULD NOT expose its mutable
  internal state as the value model.
- Equality below is **structural equality**, not reference identity or general
  mathematical equivalence. Equality checks MUST NOT mutate their inputs.
- If interchange is provided, the reconstructed value MUST be structurally
  equivalent to the original. Preserving information excluded from equality,
  such as insertion order or source positions, is not required. Unsupported or
  invalid formats MUST be explicitly rejected. This document does not specify
  a concrete encoding, version, or API name. Structurally equivalent values
  are not required to have byte-identical interchange representations.
- An interchange format for multiple Morphion kinds is expected to use a
  shared envelope with a kind tag and a kind-specific payload. The tag values
  and payload schemas are not yet defined.
- Coefficient payloads are expected to use recursive tagged values that
  distinguish scalars, ordered arrays, ordinary maps, and document nodes. The
  tag names and JSON shape are not yet defined.

## Value normalization

Normalization turns a valid Morphion into the normal form defined for its kind.
A non-normal value is valid but does not meet the normal-form conditions;
invalid input is not eligible for normalization. Apart from the document
Morphion example below, normal forms and operation availability for each kind
are not yet defined.

A future normalization API (provisionally `normalizeMorphion`) MUST meet the
following requirements. The name and concrete input and output types are not
settled, and this does not imply the API is implemented.

- Validate input before normalization and explicitly reject invalid values;
  do not repair missing or duplicate terms.
- Return a normal form of the same kind that is structurally equivalent to
  the input.
- Normalizing the result again does not change its normal-form representation.
  Reference identity is not required.
- Do not mutate input; mutating the result must not mutate the input or another
  independent result.
- Do not perform operations that change structural equality. In particular,
  do not simplify MathJSON expressions based on mathematical equivalence,
  combine coefficients, or change the Morphion kind.

Value normal forms and interchange encoding are separate. Normalized values
are not required to have byte-identical interchange representations when they
are equivalent. Expression MorphionForm base and term order is part of
structural equality, so normalization does not reorder them.

## Future node representation and Matra Program

The document-profile node construction, part access, List, and JSON representation
in this section are implemented in the [grammar](./grammar.md) and
[data model](./data-model.md). See the [migration guide](./morphion-migration.md).
The heading is retained for existing links. Native compiler-source syntax and ABI
are unchanged. MathJSON integration and exact numeric addresses below remain future work.

### Nodes, addresses, and JSON

A node's tag, props, and children correspond directly to addresses of the same
Morphion. Numeric `0` is the tag, positive integer `n` is `children[n - 1]`,
and strings are prop keys. Numeric `0` and string `"0"` are distinct.
Child addresses are contiguous from `1`, and entries containing `0`, `false`,
`null`, or an empty string are not omitted. The following JSON and
address-value pairs describe the same node. The pairs illustrate the
correspondence; they do not define a Matra Program node literal or KV-array
interchange format.

```json
[{"p": {"class": "lead", "0": "zero"}}, "Hello"]
```

```text
0 → "p"
1 → "Hello"
"class" → "lead"
"0" → "zero"
```

The new JSON node representation is `[head, ...children]`. The head is a
non-empty string tag or an object whose sole key is a non-empty tag and whose
value is an ordinary props object. A string is the normal form for empty
props. `[{"p": {}}, "Hello"]` is also valid, but normalizes to
`["p", "Hello"]`. Invalid heads are not repaired. Interchange does not require
byte identity.

JSON arrays are interpreted as nodes, and array values are represented as
`["List", ...elements]`. Objects outside the head are ordinary maps; their
values follow the same rules recursively. The head object represents the tag
and props, not a child or string-addressed entry itself.

| Input | Meaning |
| --- | --- |
| `["Rational", 1, 2]` | Tag `Rational`, children `1` and `2` |
| `["p", ["em", "x"]]` | Tag `p`, child is an `em` node |
| `["List", "a", "b"]` | Tag `List`, children `"a"` and `"b"` |
| `["hr"]` | Tag `hr`, empty props and children |

`[]`, `[1, 2]`, `[["a"], "b"]`, `[{}, "b"]`,
`[{"a": {}, "b": {}}, "c"]`, and `[{"p": 1}]` are rejected for a missing
or invalid head. Numeric heads, including `[0, "p"]`, are reserved for future
uses and have no meaning here. JSON-array value representations are distinct
from JavaScript API entry arrays. Entries alone are not necessarily a complete
interchange format.

### Matra Program construction and access

`[...]` is a node construction expression. Its elements are ordinary expressions
evaluated once each from left to right; the head is validated only after all
elements evaluate successfully. If an element fails, later elements are not
evaluated. An invalid head produces an explicit error. For example, in
`[1, effect()]`, `effect()` is evaluated before the head is rejected if the
call succeeds.

```matra
let tag = "p"
let text = "Hello"
let node = [tag, text]
node[0] // "Hello"
Morphion.get(node, 0) // "p"
```

For every node, `node[i]` uses a zero-based child index, so `node[0]` is the
first child. String indexes and `node.name` access string addresses; `tag`, `props`, and
`children` are no longer reserved members. A prop of that name can be accessed
by either `node["children"]` or `node.children`.

Matra Program's `Morphion.get(node, exponent)`, `Morphion.has(node, exponent)`,
and `Morphion.with(node, exponent, value)` access Morphion addresses.
`with` returns a new node with an existing address
replaced and does not mutate its input. Exponent `0` is the tag, positive
integer `n` is `children[n - 1]`, and a string is a prop key. The replacement
for the tag must be a string. A missing address throws `RangeError` for `get`
and `with`, and returns `false` for `has`; invalid nodes, exponents, or values
throw `TypeError`. These namespace functions are ordinary shadowable built-ins.

`List(...)` and `Rational(...)` remain ordinary function calls, with
shadowable built-in constructors. Calls do not become special node
syntax. The built-ins can be shadowed in lexical scopes. For example,
`List("a", "b")` and `List { "a"; "b" }` construct the same List node.
`[...]` is not shorthand for List: `["a", "b"]` is a node tagged `"a"`.
Migration must account for existing array literals, reserved member access,
and code returning arrays.

### List and domains

List is a shared node: Morphion numeric address `0` is `"List"` and positive
integer addresses are elements. In Matra Program, `node[i]` uses zero-based
indexing and accesses Morphion address `i + 1`, regardless of tag or props; use
`Morphion.get(node, 0)` to get its tag. `length(node)` returns the number of
children, while `for` and child spread `...` operate on children. These
operations reject non-node values. A `for` expression returns a
List without props whose children are the completed iteration values; zero
iterations yield an empty List. An iteration terminated by `break` contributes no value.
Explicit child spread expands one level; an ordinary node used directly as a
child is not automatically spread.

Core handles the shared structure; domains such as Math and HTML define their
own meanings and operations. Math may treat List as a mathematical expression.
The direction is to support Math within HTML, but integration APIs and
rendering are undecided. Whether to introduce a separate general-purpose
`Array` remains open. Node construction and mathematical evaluation are
separate operations.

MathJSON is one interchange target; Matra's value model is not defined solely
by MathJSON. MathJSON input is to be interpreted by Math-side constructors
according to its kinds. Strings and symbols are distinct: for example,
MathJSON `"x"` is a symbol and `{"str": "x"}` is a string. An ordinary Matra
map is not implicitly interpreted as MathJSON. A spelling such as
`Symbol("x")` and a node wrapper for symbols are provisional; the concrete
representation is undecided. The direction is to escape collisions between
symbols and function expressions, but the concrete representation, conversion,
and diagnostics are undecided. The handling of unregistered functions and
metadata is also undecided. Unsupported values must not silently be
converted to different values or lose information. The Matra Program `entries`
API and a concrete KV-array representation are also undecided.

### Future exact numeric addresses

Separate from document node addresses, the direction for exact Linearion and
Planarion numeric addresses is to use rationals. A real is a canonical
rational, and a complex number is an ordered pair of canonical rational real
and imaginary parts. A rational is reduced, has a positive denominator, and
represents zero as `0/1`; integer components are canonical arbitrary-precision
decimal strings. Unreduced `2/4`, for example, is invalid and is not repaired
by normalization. General expression simplification is not performed.
String encoding of integer components applies to exact addresses; it does not
convert ordinary numeric node operands to strings.

IEEE 754 and exact addresses remain distinct representations even when
mathematically equal. Compound addresses are compared structurally, and
duplicates are rejected. JavaScript input is to accept Maps as well, but
duplicates already overwritten during Map construction cannot be recovered.
Future JavaScript API output is to use frozen entry arrays in canonical order.
Ordinary coefficient maps use string keys and tagged frozen entries; they
preserve input order, but equality ignores it. Concrete JavaScript types, the
tagged union, and alignment with the new node representation remain open.
Whether IEEE 754 addresses distinguish `+0` and `-0` also remains open; this is
separate from document node numeric addresses above.

## Document Morphion

A document Morphion is a finite map from addresses to coefficients for one
document node. This section follows the current document correspondence and
limits addresses to non-negative safe integers or strings. JavaScript APIs may
accept a `Map` or an entry array as input representations; neither is mandated
as the value model. When using a `Map`, numeric and string keys are distinct,
so numeric `1` and string `"1"` are different keys.

Numeric address `0` denotes a string tag, positive integer `n` denotes
`children[n - 1]`, and string `key` denotes `props[key]`. Child addresses MUST
be contiguous from `1`. Exactly one address `0` MUST exist and its coefficient
MUST be a string. Negative, fractional, unsafe integer numeric addresses, and
all other key types MUST be rejected. Numeric `-0` and `0` are the same
address. The mapping and coefficient acceptance and rejection rules follow the
[Data Model](./data-model.md#morphion-correspondence).

For APIs accepting a `Map` or entry array, each entry MUST be a two-element
`[address, coefficient]` array, and duplicate addresses MUST be rejected before
normalization. The `Map` constructor overwrites duplicate keys, so entries must
be checked before converting them to a `Map`. Map insertion order and
entry-array order are not part of the value. `Array.from(map)` produces an
entry array when a `Map` is used, but passing a `Map` directly to
`JSON.stringify()` does not serialize its entries. These are JavaScript
representation conversions, not a complete interchange format.

For document Morphion normalization, when entries are represented in order,
numeric address `0` comes first, followed by child numeric addresses in
ascending order, then string addresses in ascending UTF-16 code unit order.
Numeric address `-0` is represented as `0`. This is a representation rule and
does not affect value equality. Missing child positions, a missing tag, and
duplicate addresses are invalid, not merely non-normal. For example, the
entries `[["class", "lead"], [1, "Hello"], [-0, "p"]]` are valid and normalize
to the address order `[[0, "p"], [1, "Hello"], ["class", "lead"]]`.
`[[0, "p"], [-0, "q"]]` is rejected because the addresses are duplicates.

Two document Morphions are equal if and only if their address sets match and the
coefficients at each address are structurally equal. Numeric and string
addresses are distinct, and input representation order is ignored. Coefficient comparison considers
scalar types and values, array order, map keys and values, and node tags, props,
and children. Map key order is ignored. Node source positions are ignored.
Numeric `-0` and `0` are equal. Node coefficients and ordinary maps are
distinct; node-shaped data inside arrays and maps is not reinterpreted as a
node.

A term containing `0`, `false`, `null`, or an empty string is distinct from an
absent term. Addition and multiplication of document terms, combination of like
terms, and zero-term elimination are not defined.
This does not prohibit algebraic operations on documents. The
[character and document layout algebra](./document-algebra.md) proposes
addition and subtraction of positioned content as a separate value.
Conversion from a document AST and round trips are unspecified.

Interchange MUST distinguish a document node coefficient from an ordinary map or
array. Source positions need not be preserved. Converting the outer mapping to
an entry array alone does not necessarily meet this interchange contract.
Current conversions recognize a node-shaped object directly at a coefficient
as a node; distinguishing an ordinary map of that shape there requires an
additional representation.

This example has a child at numeric address `1` and a property at string
address `"1"`:

```js
const morphion = new Map([
  [0, "p"],
  [1, "Hello"],
  [2, 0],
  ["1", "property"],
])

JSON.stringify(Array.from(morphion))
// [[0,"p"],[1,"Hello"],[2,0],["1","property"]]
```

The child and property are distinct entries. A value without the child entry
is unequal. A value without the exponent `0` tag, or with child exponent `2`
but not `1`, is invalid.

## Expression MorphionForm

An expression MorphionForm has a sequence of bases and an ordered sequence of
terms, each with a coefficient and an exponent vector. This example uses the existing
`MorphionForm` shape:

```json
{
  "head": "MorphionForm",
  "attributes": {
    "bases": ["x"],
    "terms": [
      { "key": [1], "coeff": 2 },
      { "key": [0], "coeff": 1 }
    ]
  }
}
```

The example represents the term structure of `2*x + 1`. Bases and coefficients
use the [`MathJson`](../packages/math/src/types.ts) subset: finite numbers,
strings, booleans, `null`, or arrays with a string head and recursive operands.
Each exponent MUST be a safe integer and each vector's length MUST equal the
number of bases. Structurally identical bases and identical term vectors MUST
NOT be duplicated. Negative exponents and empty base or term sequences are
allowed. This contract imposes no term-count limit on the value itself.

Structural equality recursively compares base and term sequences **in order**.
It requires matching scalar types and values, array elements and order, exponent
vectors, and coefficients. Numeric `-0` and `0` are equal. The comparison does
not infer equality from reordering bases or terms, simplifying coefficients, or
the mathematical equivalence of different expressions. A generator's ordering
normalization is distinct from equality of arbitrary values.
Reversing the terms in the example above produces a structurally unequal value.
With one base, a term with an empty exponent vector or two terms with vector
`[1]` are invalid.

This value contract does not evaluate the mathematical meaning inside a base,
including a function application. A particular conversion or computation API
may restrict supported expressions or domains, but MUST state its limits and
failures. The current `morphionize()` has a 256-term expansion limit; this is
not a size limit on arbitrary MorphionForm values.

## Implementation boundary

The current `astToMorphion()` and `morphionToAST()` convert document nodes.
`getMorphionValue()` and `replaceMorphionValue()` retrieve or replace the
coefficient of an existing exponent.
`getDocumentMorphionPart(node, exponent)` retrieves the same part from a
document node. `hasDocumentMorphionPart(node, exponent)` validates the node and
returns a boolean indicating whether that part exists. Parts containing `0`,
`false`, `null`, or an empty string are present; numeric `0` and string `"0"`
are distinct exponents. A missing exponent returns `false`; an invalid node or
exponent throws `TypeError`. The input is not modified.
These JavaScript APIs always use Morphion addresses and do not apply
zero-based child indexing. In Matra Program, `node[i]` is zero-based child
indexing, while `Morphion.get/has/with` provide explicit address operations;
see the [grammar](./grammar.md#document-node-part-access).
For these operations, a missing exponent throws `RangeError` and an invalid
value throws `TypeError`. Replacement returns exponent `0`, children
in ascending integer order, then property keys in UTF-16 code unit order.

`equalDocumentMorphions(left, right)` validates both document Morphions and
returns a boolean according to the document structural equality defined above.
Invalid inputs throw `TypeError`. It does not mutate its inputs or add a Matra
global name.

The current `morphionize()` generates expression MorphionForm from MathJSON.
`getMorphionBases()`, `getMorphionTerms()`, and `getMorphionCoefficient()`
validate the value and return copies of bases, terms, or the coefficient at an
exponent vector. A missing term throws `RangeError`; invalid values and vectors
throw `TypeError`. `equalMathMorphionForms(left, right)` validates both expression
MorphionForms and returns a boolean according to the structural equality above.
Invalid inputs throw `TypeError`; it does not infer mathematical equivalence.
These operations do not mutate inputs or add Matra global names. A general value
validation API and lossless interchange are not provided.

## Expression MorphionForm basis inspection

The following `@matra/math` JavaScript / TypeScript APIs accept an expression
MorphionForm and a basis. The basis is matched structurally as `MathJson`;
the mathematical meaning inside function applications is not evaluated.

- `getMathMorphionExponents(form, basis)` returns distinct exponents in numeric
  ascending order. `-0` and `0` are the same exponent and are returned as `0`.
  An empty term list yields an empty array.
- `getMathMorphionExponentRange(form, basis)` returns `{ min, max }`, or `null`
  when the term list is empty.
- `getMathMorphionCoefficientByBasis(form, basis, exponent)` selects terms with
  the exponent and returns a MorphionForm with the selected basis and its vector
  component removed. It preserves the remaining basis and term order and
  coefficients. If no bases remain, the term has an empty vector. A missing
  exponent throws `RangeError`.

All three include zero-coefficient terms and do not simplify expressions or
combine coefficients. Bases are treated as structural atoms: the operations do
not analyze occurrences of the selected basis inside other bases or
coefficients, and do not guarantee general mathematical coefficient extraction.
A missing basis throws `RangeError`; invalid MorphionForms or bases and
exponents that are not safe integers throw `TypeError`. Inputs are not mutated,
and results do not share mutable data with inputs or independent results.

## Document part path operations

Core's JavaScript / TypeScript APIs accept document nodes.
`getDocumentMorphionPartAtPath(node, path)` returns a copy of the part;
`hasDocumentMorphionPartAtPath(node, path)` returns whether the part exists;
`replaceDocumentMorphionPartAtPath(node, path, value)` returns a new root node
with an existing part replaced. They add no Matra global names or grammar.

`path` is an array of exponents from the root, and paths returned by
`findDocumentMorphionNodes()` can be used directly. Numeric `0` denotes a tag,
positive integers denote one-based children, and strings denote property keys.
An empty path identifies the root: retrieval returns a copy, existence returns
`true`, and replacement requires a document node. For a nonempty path, the target at each
step must be a node; arrays and ordinary maps are not traversed. Node-shaped
objects are recognized as nodes as in the existing document conversions.

Replacement only targets existing parts, and a tag replacement must be a
string. Inputs, replacement values, and results do not share mutable data;
node source positions are omitted from copies. Retrieval and replacement throw
`RangeError` for a missing exponent; existence returns `false` whether the
missing exponent is intermediate or final. Parts containing values such as
`null` or `false` exist. Invalid paths, nodes, exponents, intermediate non-node
values, and replacements throw `TypeError`. The entire path and document node
are validated, and inputs are not modified.

## Document node transformation

Core's `mapDocumentMorphionNodes(node, predicate, transform)` accepts a document
node and returns a new root node. It visits nodes bottom-up, including the root.
At each node it visits children in order, then props in ascending UTF-16 code
unit order. It follows only nodes directly at child or property positions, not
values inside arrays or ordinary maps.

The predicate and transform receive copies of the node with transformed
children, and of its exponent path from the original root. The predicate must
return a boolean; the transform is called only when it returns `true`. Changes
made by the predicate do not affect the transform or result. The transform must
return a document node, which is copied. Nodes added by the transform are not
visited again. An ancestor transformation can make an original path invalid in
the result.

The input is not modified, and the result shares no mutable data with the input,
callback arguments, or transform return values. Each callback receives independent
copies; node source positions are omitted. Invalid inputs or callbacks,
non-boolean predicate results, and invalid transform results throw `TypeError`;
callback errors propagate unchanged. No Matra global names or grammar are added.

## Search APIs

The following JavaScript / TypeScript APIs do not claim compatibility with
similarly named Wolfram Language functions and add no Matra global names or
reserved words.

- Core's `findDocumentMorphionNodes(terms, predicate)` searches depth-first,
  including the document Morphion root, and returns matching `{ node, path }`
  entries. `path` is an exponent sequence from the root: `[]` for the root,
  one-based integers for children, and string keys for properties. At each
  node it visits children in order, then props in ascending UTF-16 code unit
  order. It follows only nodes directly at child or property positions, not
  values inside arrays or maps.
- Math's `selectMathMorphionTerms(form, predicate)` returns matching expression
  terms in their original order. It does not numerically evaluate coefficients
  or decide mathematical equivalence.

The predicate receives a copy of the candidate and MUST return a boolean.
The document node predicate also receives a copy of the exponent path. No
matches produce an empty array. Returned nodes, paths, and terms do not share
mutable data with inputs or other independent results. Invalid inputs,
non-function predicates, and non-boolean predicate results throw `TypeError`;
errors thrown by the predicate propagate unchanged.

The current Markdown math integration evaluates, simplifies, and numerically
approximates MathJSON; it does not have a contract for accepting MorphionForm.
Any such integration needs separately specified inputs, outputs, and diagnostics.
Semantic representation of custom math symbols follows the existing Content
MathML and OpenMath CD policy.
