export interface Branches {
  readonly parent: Int32Array
  readonly children: Int32Array
  readonly first: Int32Array
  readonly count: Int32Array
}

export class Tidy {
  readonly middle: Float64Array
  readonly prelim: Float64Array
  readonly mod: Float64Array
  readonly #branches: Branches
  readonly #apart: (a: number, b: number) => number
  readonly #change: Float64Array
  readonly #shift: Float64Array
  readonly #thread: Int32Array
  readonly #ancestor: Int32Array
  readonly #rank: Int32Array

  constructor(branches: Branches, apart: (a: number, b: number) => number) {
    const capacity = branches.parent.length
    this.#branches = branches
    this.#apart = apart
    this.middle = new Float64Array(capacity)
    this.prelim = new Float64Array(capacity)
    this.mod = new Float64Array(capacity)
    this.#change = new Float64Array(capacity)
    this.#shift = new Float64Array(capacity)
    this.#thread = new Int32Array(capacity).fill(-1)
    this.#ancestor = Int32Array.from({ length: capacity }, (_, index) => index)
    this.#rank = new Int32Array(capacity)
  }

  settle(from: number, to: number): number {
    if (to <= from) return 0
    const { children, count } = this.#branches
    const { prelim, mod, middle } = this
    const head = children[from] ?? 0
    let fallback = head
    for (let at = from; at < to; at++) {
      const node = children[at] ?? 0
      const own = middle[node] ?? 0
      this.#rank[node] = at
      if (at === from) {
        prelim[node] = own
        continue
      }
      const left = children[at - 1] ?? 0
      prelim[node] = (prelim[left] ?? 0) + this.#apart(left, node)
      if ((count[node] ?? 0) > 0) mod[node] = (prelim[node] ?? 0) - own
      fallback = this.#apportion(node, left, head, fallback)
    }
    let shift = 0
    let change = 0
    for (let at = to - 1; at >= from; at--) {
      const node = children[at] ?? 0
      prelim[node] = (prelim[node] ?? 0) + shift
      mod[node] = (mod[node] ?? 0) + shift
      change += this.#change[node] ?? 0
      shift += (this.#shift[node] ?? 0) + change
    }
    return ((prelim[head] ?? 0) + (prelim[children[to - 1] ?? 0] ?? 0)) / 2
  }

  #apportion(node: number, left: number, head: number, fallback: number): number {
    const { prelim, mod } = this
    const { parent } = this.#branches
    let innerRight = node
    let outerRight = node
    let innerLeft = left
    let outerLeft = head
    let sumInnerRight = mod[node] ?? 0
    let sumOuterRight = sumInnerRight
    let sumInnerLeft = mod[left] ?? 0
    let sumOuterLeft = mod[head] ?? 0
    let nextLeft = this.#last(innerLeft)
    let nextRight = this.#first(innerRight)
    while (nextLeft >= 0 && nextRight >= 0) {
      innerLeft = nextLeft
      innerRight = nextRight
      outerLeft = this.#first(outerLeft)
      outerRight = this.#last(outerRight)
      this.#ancestor[outerRight] = node
      const push =
        (prelim[innerLeft] ?? 0) +
        sumInnerLeft -
        (prelim[innerRight] ?? 0) -
        sumInnerRight +
        this.#apart(innerLeft, innerRight)
      if (push > 0) {
        const above = this.#ancestor[innerLeft] ?? 0
        this.#move(parent[above] === parent[node] ? above : fallback, node, push)
        sumInnerRight += push
        sumOuterRight += push
      }
      sumInnerLeft += mod[innerLeft] ?? 0
      sumInnerRight += mod[innerRight] ?? 0
      sumOuterLeft += mod[outerLeft] ?? 0
      sumOuterRight += mod[outerRight] ?? 0
      nextLeft = this.#last(innerLeft)
      nextRight = this.#first(innerRight)
    }
    if (nextLeft >= 0 && this.#last(outerRight) < 0) {
      this.#thread[outerRight] = nextLeft
      mod[outerRight] = (mod[outerRight] ?? 0) + sumInnerLeft - sumOuterRight
    }
    if (nextRight >= 0 && this.#first(outerLeft) < 0) {
      this.#thread[outerLeft] = nextRight
      mod[outerLeft] = (mod[outerLeft] ?? 0) + sumInnerRight - sumOuterLeft
      return node
    }
    return fallback
  }

  #move(from: number, to: number, push: number): void {
    const share = push / ((this.#rank[to] ?? 0) - (this.#rank[from] ?? 0))
    this.#change[to] = (this.#change[to] ?? 0) - share
    this.#shift[to] = (this.#shift[to] ?? 0) + push
    this.#change[from] = (this.#change[from] ?? 0) + share
    this.prelim[to] = (this.prelim[to] ?? 0) + push
    this.mod[to] = (this.mod[to] ?? 0) + push
  }

  #first(node: number): number {
    const { children, first, count } = this.#branches
    return (count[node] ?? 0) > 0 ? (children[first[node] ?? 0] ?? -1) : (this.#thread[node] ?? -1)
  }

  #last(node: number): number {
    const { children, first, count } = this.#branches
    const many = count[node] ?? 0
    return many > 0 ? (children[(first[node] ?? 0) + many - 1] ?? -1) : (this.#thread[node] ?? -1)
  }
}
