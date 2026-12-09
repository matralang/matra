/** 標準文法の暫定 host value ABI。制御フローは生成 Wasm が実行する。 */
import {
  documentBuiltins,
  getDocumentMorphionPart,
  getMatraMember,
  listItems,
  nodeFromItems,
} from "../ast/node-value.mjs"

export async function instantiateMatra(bytes, { globals = {}, nodeComponents = {} } = {}) {
  const module = bytes instanceof WebAssembly.Module ? bytes : await WebAssembly.compile(bytes)
  return instantiateMatraSync(module, { globals, nodeComponents })
}

export function instantiateMatraSync(module, { globals = {}, nodeComponents = {} } = {}) {
  const values = [undefined]
  const intern = value => {
    values.push(value)
    return values.length - 1
  }
  const value = handle => {
    if (!Number.isInteger(handle) || handle < 0 || handle >= values.length)
      throw new RangeError("Invalid Matra value handle")
    return values[handle]
  }
  const scopes = [undefined]
  const scope = handle => {
    const result = scopes[handle]
    if (!result) throw new RangeError("Invalid Matra scope handle")
    return result
  }
  const binding = (handle, name) => {
    for (let current = scope(handle); current; current = current.parent) {
      if (current.bindings.has(name)) return current
    }
    throw new ReferenceError(`Unknown name: ${name}`)
  }
  const own = (object, name, item) => {
    Object.defineProperty(object, name, {
      value: item,
      enumerable: true,
      configurable: true,
      writable: true,
    })
    return object
  }
  const array = handle => {
    const result = value(handle)
    if (!Array.isArray(result)) throw new TypeError("Expected an array")
    return result
  }
  let instance
  let root
  const imports = {
    matra: {
      literal(pointer, length) {
        return intern(
          JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(
              new Uint8Array(instance.exports.memory.buffer, pointer, length),
            ),
          ),
        )
      },
      scope(parent) {
        scopes.push({
          parent: parent
            ? scope(parent)
            : {
                bindings: new Map(
                  Object.entries(documentBuiltins).map(([name, item]) => [name, intern(item)]),
                ),
              },
          bindings: parent
            ? new Map()
            : new Map(Object.entries(globals).map(([name, item]) => [name, intern(item)])),
        })
        if (!parent) root = scopes.length - 1
        return scopes.length - 1
      },
      bind(env, key, item) {
        const name = value(key)
        const target = scope(env)
        if (target.bindings.has(name)) throw new SyntaxError(`Duplicate binding: ${name}`)
        target.bindings.set(name, item)
        return item
      },
      assign(env, key, item) {
        binding(env, value(key)).bindings.set(value(key), item)
        return item
      },
      get(env, key) {
        return binding(env, value(key)).bindings.get(value(key))
      },
      array() {
        return intern([])
      },
      push(target, item) {
        array(target).push(value(item))
        return target
      },
      spread(target, items) {
        array(target).push(...listItems(value(items)))
        return target
      },
      object() {
        return intern({})
      },
      property(target, key, item) {
        own(value(target), value(key), value(item))
        return target
      },
      member(target, key) {
        const object = value(target)
        const name = value(key)
        return intern(getMatraMember(object, name))
      },
      unary(op, operand) {
        const operator = value(op)
        const item = value(operand)
        if (operator === "node") return intern(nodeFromItems(array(operand)))
        if (operator === "List") return intern(nodeFromItems(["List", ...array(operand)]))
        if (operator === "!") return intern(!item)
        if (operator === "-") return intern(-Number(item))
        throw new TypeError("Unknown unary operator")
      },
      binary(op, left, right) {
        const a = value(left)
        const b = value(right)
        const operators = {
          "+": () => a + b,
          "-": () => a - b,
          "*": () => a * b,
          "/": () => a / b,
          "==": () => a === b,
          "!=": () => a !== b,
          "<": () => a < b,
          "<=": () => a <= b,
          ">": () => a > b,
          ">=": () => a >= b,
          "[": () => getDocumentMorphionPart(a, b),
        }
        const operation = operators[value(op)]
        if (!operation) throw new TypeError("Unknown binary operator")
        return intern(operation())
      },
      truthy(item) {
        return Number(Boolean(value(item)))
      },
      function(index, env) {
        return intern((...args) =>
          value(instance.exports.__functions.get(index)(env, intern(args))),
        )
      },
      call(callee, args) {
        const fn = value(callee)
        if (typeof fn !== "function") throw new TypeError("Call target is not a function")
        return intern(fn(...array(args)))
      },
      node(tag, props, children) {
        const name = value(tag)
        const attributes = value(props)
        const items = array(children)
        if (Object.hasOwn(nodeComponents, name)) {
          return intern(nodeComponents[name](attributes, nodeFromItems(["List", ...items])))
        }
        return intern({ tag: name, props: attributes, children: items })
      },
      length(target) {
        return listItems(value(target)).length
      },
      item(target, index) {
        const targetValue = value(target)
        const items = Array.isArray(targetValue) ? targetValue : listItems(targetValue)
        return intern(items[index] ?? null)
      },
    },
  }
  instance = new WebAssembly.Instance(module, imports)
  return {
    instance,
    run: () => value(instance.exports.run()),
    getBinding(name) {
      return value(binding(root, name).bindings.get(name))
    },
    setBinding(name, item) {
      binding(root, name).bindings.set(name, intern(item))
    },
  }
}
