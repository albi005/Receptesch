export interface DagStepLike {
  stepNumber: number
  title: string
  description: string
  durationMin: number
  dependsOn: number[]
}

export type DiagramDirection = 'TD' | 'LR'
export type StepCookStatus = 'done' | 'ready' | 'locked'

export function validateStepDag(steps: DagStepLike[]): void {
  if (steps.length === 0) return

  const stepNumbers = new Set<number>()
  for (const step of steps) {
    if (step.stepNumber < 1) {
      throw new Error('A lépések sorszáma legalább 1 legyen.')
    }
    if (stepNumbers.has(step.stepNumber)) {
      throw new Error(`Duplikált lépéssorszám: #${step.stepNumber}.`)
    }
    stepNumbers.add(step.stepNumber)
  }

  const dependents = new Map<number, number[]>()
  const inDegree = new Map<number, number>()
  for (const num of stepNumbers) {
    dependents.set(num, [])
    inDegree.set(num, 0)
  }

  for (const step of steps) {
    const uniqueDeps = [...new Set(step.dependsOn)]
    for (const dep of uniqueDeps) {
      if (dep === step.stepNumber) {
        throw new Error(`A #${step.stepNumber} lépés nem függhet saját magától.`)
      }
      if (!stepNumbers.has(dep)) {
        throw new Error(`A #${step.stepNumber} lépés nem létező lépésre hivatkozik (#${dep}).`)
      }
      dependents.get(dep)!.push(step.stepNumber)
      inDegree.set(step.stepNumber, (inDegree.get(step.stepNumber) ?? 0) + 1)
    }
  }

  const queue: number[] = []
  for (const [num, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(num)
  }

  let visited = 0
  while (queue.length > 0) {
    const current = queue.shift()!
    visited++
    for (const next of dependents.get(current) ?? []) {
      const updated = (inDegree.get(next) ?? 0) - 1
      inDegree.set(next, updated)
      if (updated === 0) queue.push(next)
    }
  }

  if (visited !== steps.length) {
    const cycleNodes = [...inDegree.entries()]
      .filter(([, deg]) => deg > 0)
      .map(([num]) => num)
      .sort((a, b) => a - b)
      .map((n) => `#${n}`)
      .join(', ')
    throw new Error(`A lépések függőségi gráfja kört tartalmaz (${cycleNodes}).`)
  }
}

export function wouldCreateCycle(
  steps: DagStepLike[],
  sourceStep: number,
  targetStep: number,
): boolean {
  if (sourceStep === targetStep) return true
  const byNumber = new Map(steps.map((s) => [s.stepNumber, s]))

  const visited = new Set<number>()
  const stack = [sourceStep]
  while (stack.length > 0) {
    const current = stack.pop()!
    if (current === targetStep) return true
    if (visited.has(current)) continue
    visited.add(current)
    const step = byNumber.get(current)
    if (step) {
      for (const dep of step.dependsOn) {
        stack.push(dep)
      }
    }
  }
  return false
}

export function getStepCookStatus(
  step: DagStepLike,
  completedSteps: Set<number>,
  validStepNumbers: Set<number>,
): StepCookStatus {
  if (completedSteps.has(step.stepNumber)) return 'done'
  const deps = step.dependsOn.filter((d) => validStepNumbers.has(d))
  return deps.every((d) => completedSteps.has(d)) ? 'ready' : 'locked'
}

function escapeMermaidLabel(text: string): string {
  return text.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim()
}

export interface MermaidGenOptions {
  direction?: DiagramDirection
  completedSteps?: Set<number>
}

export function stepsToMermaid(
  steps: DagStepLike[],
  options: MermaidGenOptions = {},
): string {
  if (steps.length === 0) return ''

  const { direction = 'TD', completedSteps } = options
  const sorted = [...steps].sort((a, b) => a.stepNumber - b.stepNumber)
  const validNumbers = new Set(sorted.map((s) => s.stepNumber))
  const lines: string[] = [`flowchart ${direction}`]

  for (const step of sorted) {
    const safeTitle = escapeMermaidLabel(step.title || `${step.stepNumber}. lépés`)
    const prefix = completedSteps?.has(step.stepNumber) ? '✓ ' : ''
    const durationPart = step.durationMin > 0 ? ` · ${step.durationMin} perc` : ''
    const label = `"${prefix}${step.stepNumber}. ${safeTitle}${durationPart}"`
    lines.push(`  S${step.stepNumber}(${label})`)
  }

  for (const step of sorted) {
    const deps = step.dependsOn.filter((d) => validNumbers.has(d) && d !== step.stepNumber)
    for (const dep of deps) {
      lines.push(`  S${dep} --> S${step.stepNumber}`)
    }
  }

  if (completedSteps) {
    lines.push('  classDef done fill:#dcfce7,stroke:#16a34a,color:#14532d,stroke-width:2px')
    lines.push('  classDef ready fill:#fef9c3,stroke:#ca8a04,color:#713f12,stroke-width:2.5px')
    lines.push('  classDef locked fill:#f1f5f9,stroke:#94a3b8,color:#475569,stroke-width:1px')

    for (const step of sorted) {
      const status = getStepCookStatus(step, completedSteps, validNumbers)
      lines.push(`  class S${step.stepNumber} ${status}`)
    }
  } else {
    lines.push('  classDef stepNode fill:#ffffff,stroke:#475569,color:#0f172a,stroke-width:1.5px')
    for (const step of sorted) {
      lines.push(`  class S${step.stepNumber} stepNode`)
    }
  }

  return lines.join('\n')
}
