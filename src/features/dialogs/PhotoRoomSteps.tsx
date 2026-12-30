import { useState } from 'react'
import { furnitureItems } from '@/domain/photo-room'
import type { RoomDraft } from '@/domain/room'
import { GenerationProgress } from './GenerationProgress'
import { MatchingForm } from './MatchingForm'
import { MeasurementsForm } from './MeasurementsForm'
import type { PreparedPhoto } from './photo-files'
import { PhotoRoomForm } from './PhotoRoomForm'
import { RoomShapeForm } from './RoomShapeForm'
import type { PhotosUpdate } from './usePhotoPicker'
import type { PhotoRoom } from './usePhotoRoom'

interface PhotoRoomStepsProps {
  photoRoom: PhotoRoom
  values: RoomDraft
  onChange: (values: RoomDraft) => void
  photos: readonly PreparedPhoto[]
  onPhotosChange: PhotosUpdate
  onBack: () => void
}

/** "From photos": the form or the progress of the current step. What was typed survives a failure and "Back". */
export function PhotoRoomSteps({ photoRoom, values, onChange, photos, onPhotosChange, onBack }: PhotoRoomStepsProps) {
  const { step, shape, reshape, matches, match, detailed, setDetailed, analyze, confirmShape, confirmFurniture, generate, cancel, back } = photoRoom
  const [measured, setMeasured] = useState<Readonly<Record<string, number>>>({})
  switch (step.type) {
    case 'photos':
      return (
        <PhotoRoomForm
          values={values}
          onChange={onChange}
          photos={photos}
          onPhotosChange={onPhotosChange}
          detailed={detailed}
          onDetailedChange={setDetailed}
          error={step.error}
          onBack={onBack}
          onSubmit={() => {
            // A new analysis may give the same keys to other items.
            setMeasured({})
            void analyze(values, photos)
          }}
        />
      )
    case 'shape':
      return (
        shape && (
          <RoomShapeForm
            outline={shape.outline}
            onChange={reshape}
            estimate={shape.estimate}
            explanation={step.analysis.shape.explanation}
            error={step.error}
            onBack={back}
            onConfirm={() => void confirmShape(values, photos, step.analysis)}
          />
        )
      )
    case 'furniture':
      return (
        <MatchingForm
          items={furnitureItems(step.analysis)}
          matches={matches}
          onChange={match}
          error={step.error}
          onBack={back}
          onConfirm={() => void confirmFurniture(values, photos, step.analysis)}
        />
      )
    case 'measurements':
      return (
        <MeasurementsForm
          fields={step.fields}
          values={measured}
          onChange={(id, cm) => setMeasured((current) => ({ ...current, [id]: cm }))}
          error={step.error}
          onBack={back}
          onSubmit={(measurements) => void generate(values, photos, step.analysis, measurements)}
        />
      )
    case 'analyzing':
    case 'generating':
      return <GenerationProgress key={step.type} step={step.type} onCancel={cancel} />
    case 'detailing':
      return <GenerationProgress key={step.type} step={step.type} progress={step.progress} cancelLabel="Skip the details" onCancel={cancel} />
    default: {
      const unknown: never = step
      return unknown
    }
  }
}
