interface StepHeaderProps {
  step: number
  total: number
  title: string
  description: string
}

export default function StepHeader({
  step,
  total,
  title,
  description
}: StepHeaderProps): React.JSX.Element {
  return (
    <header className="mb-6">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-accent">
          Step {Math.min(step + 1, total)} of {total}
        </p>
        <div className="flex gap-1.5" aria-hidden="true">
          {Array.from({ length: total }, (_, index) => (
            <span
              key={index}
              className={
                index <= step
                  ? 'h-1.5 w-8 rounded-full bg-accent'
                  : 'h-1.5 w-8 rounded-full bg-line'
              }
            />
          ))}
        </div>
      </div>
      <h2 className="mt-3 text-xl font-semibold text-ink">{title}</h2>
      <p className="mt-1 text-sm leading-relaxed text-slate-500">{description}</p>
    </header>
  )
}
