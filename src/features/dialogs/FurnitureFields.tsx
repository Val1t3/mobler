import { Input } from '@/components/ui/input'
import { DialogDescription } from '@/components/ui/dialog'
import { LengthInput } from '@/components/LengthInput'
import { CATEGORIES } from '@/domain/catalog'
import { CATEGORY_IDS, FURNITURE_LIMITS, SHAPES } from '@/domain/furniture-model'
import { LENGTH_NOTES, UNIT_LABELS } from '@/lib/units'
import { cn } from '@/lib/utils'
import { useUnits } from '@/store/use-units'
import { INPUT_CLASS, SELECT_CLASS } from './dialog-styles'
import { FormField } from './FormField'
import { withShape, type FormLengths, type FormValues } from './furniture-form'

const SHAPE_LABELS: Record<(typeof SHAPES)[number], string> = {
  box: 'Box',
  cylinder: 'Cylinder (round table, pouf)',
  angle: 'Corner sofa (L-shaped)',
}

interface FurnitureFieldsProps {
  values: FormValues
  onChange: (update: (values: FormValues) => FormValues) => void
  /** A detailed look replaces the shape, which can no longer be picked. */
  detailed: boolean
}

/** The fields of the furniture form. */
export function FurnitureFields({ values, onChange, detailed }: FurnitureFieldsProps) {
  const units = useUnits()
  const unit = UNIT_LABELS[units]
  const { min, max } = FURNITURE_LIMITS.size
  const set = (key: Exclude<keyof FormValues, keyof FormLengths>) => (e: { target: { value: string } }) => {
    const { value } = e.target
    onChange((v) => ({ ...v, [key]: value }))
  }
  const setLength = (key: keyof FormLengths) => (cm: number) => onChange((v) => ({ ...v, [key]: cm }))

  return (
    <>
      <FormField label="Name">
        <Input className={INPUT_CLASS} value={values.name} maxLength={60} onChange={set('name')} />
      </FormField>
      <div className={cn('grid gap-2', !detailed && 'grid-cols-2')}>
        <FormField label="Category">
          <select className={SELECT_CLASS} value={values.category} onChange={set('category')}>
            {CATEGORY_IDS.map((id) => (
              <option key={id} value={id}>
                {CATEGORIES[id].label}
              </option>
            ))}
          </select>
        </FormField>
        {!detailed && (
          <FormField label="Shape">
            <select
              className={SELECT_CLASS}
              value={values.shape}
              onChange={(e) => {
                const { value } = e.target
                onChange((v) => withShape(v, value))
              }}
            >
              {SHAPES.map((shape) => (
                <option key={shape} value={shape}>
                  {SHAPE_LABELS[shape]}
                </option>
              ))}
            </select>
          </FormField>
        )}
      </div>
      {!detailed && values.shape === 'angle' && (
        <div className="grid grid-cols-2 gap-2">
          <FormField label={`Seat depth (${unit})`}>
            <LengthInput
              className={INPUT_CLASS}
              min={FURNITURE_LIMITS.seatDepth.min}
              max={max}
              value={values.seatDepth}
              onChange={setLength('seatDepth')}
            />
          </FormField>
          <FormField label="Corner return (seen on the plan)">
            <select className={SELECT_CLASS} value={values.returnSide} onChange={set('returnSide')}>
              <option value="right">On the right</option>
              <option value="left">On the left</option>
            </select>
          </FormField>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        <FormField label={`Width (${unit})`}>
          <LengthInput className={INPUT_CLASS} min={min} max={max} value={values.width} onChange={setLength('width')} />
        </FormField>
        <FormField label={`Depth (${unit})`}>
          <LengthInput className={INPUT_CLASS} min={min} max={max} value={values.depth} onChange={setLength('depth')} />
        </FormField>
        <FormField label={`Height (${unit})`}>
          <LengthInput className={INPUT_CLASS} min={min} max={max} value={values.height} onChange={setLength('height')} />
        </FormField>
      </div>
      <DialogDescription className="text-[13px]">
        Measure at the widest point. The front is the “depth” side, marked with a line on the plan.
        {units === 'imperial' && ` ${LENGTH_NOTES.imperial}`}
      </DialogDescription>
      <div className="grid grid-cols-2 gap-2">
        <FormField label="Color">
          <Input className={`${INPUT_CLASS} p-1`} type="color" value={values.color} onChange={set('color')} />
        </FormField>
        <FormField label="Product link (optional)">
          <Input className={INPUT_CLASS} type="url" placeholder="https://" value={values.link} onChange={set('link')} />
        </FormField>
      </div>
    </>
  )
}
