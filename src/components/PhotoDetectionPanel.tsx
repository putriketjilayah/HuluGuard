import React, { useId, useState } from 'react';
import { Camera, Image, ImagePlus, ShieldAlert, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { ExpeditionPhoto, PhotoStage } from '../types/huluguard';

interface PhotoDetectionPanelProps {
  stage: PhotoStage;
  photos: ExpeditionPhoto[];
  onUploadFiles: (files: FileList) => Promise<void>;
  onAddDemoPhoto: () => Promise<void>;
  onRemovePhoto: (photoId: string) => Promise<void>;
}

const BOX_COLORS = ['#263F35', '#8C623D', '#3E6B58', '#607565'];

export const PhotoDetectionPanel: React.FC<PhotoDetectionPanelProps> = ({
  stage,
  photos,
  onUploadFiles,
  onAddDemoPhoto,
  onRemovePhoto,
}) => {
  const { t } = useI18n();
  const cameraInputId = useId();
  const galleryInputId = useId();
  const [processing, setProcessing] = useState(false);

  const isLogistics = stage === 'LOGISTICS';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setProcessing(true);
    try {
      await onUploadFiles(files);
    } finally {
      setProcessing(false);
      e.target.value = '';
    }
  };

  const handleDemoClick = async () => {
    setProcessing(true);
    try {
      await onAddDemoPhoto();
    } finally {
      setProcessing(false);
    }
  };

  const renderDetectionBadge = (photo: ExpeditionPhoto) => {
    switch (photo.detection_mode) {
      case 'ONNX':
        return {
          summary: t('cv.detectionsCountLabel', { count: photo.detections.length }),
          badge: t('cv.modeOnnxBadge'),
          tone: 'border-[#263F35]/20 bg-[#EAE9DD]/80 text-[#263F35]',
        };
      case 'ONNX_EMPTY':
        return {
          summary: t('cv.noObjectsDetectedLabel'),
          badge: t('cv.modeOnnxEmptyBadge'),
          tone: 'border-[#8C623D]/35 bg-[#EAE9DD]/70 text-[#8C623D]',
        };
      case 'UNAVAILABLE':
        return {
          summary: t('cv.modelUnavailableLabel'),
          badge: t('cv.modeUnavailableBadge'),
          tone: 'border-[#8C623D]/40 bg-[#EAE9DD]/80 text-[#8C623D]',
        };
      case 'DEMO':
      default:
        return {
          summary: t('cv.detectionsCountLabel', { count: photo.detections.length }),
          badge: t('cv.modeDemoBadge'),
          tone: 'border-[#263F35]/15 bg-[#EAE9DD]/80 text-[#263F35]',
        };
    }
  };

  return (
    <div className="space-y-4">
      {/* Stage Guidance & Instructions */}
      <div className="rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD]/55 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-[#263F35]">
            {isLogistics ? t('cv.logisticsTitle') : t('cv.descentTitle')}
          </h3>
          <span className="text-xs font-medium text-[#607565]">
            {isLogistics ? t('cv.logisticsBadge') : t('cv.descentBadge')}
          </span>
        </div>

        <p className="text-sm leading-relaxed text-[#3E5246]">
          {isLogistics ? t('cv.logisticsInstructions') : t('cv.descentInstructions')}
        </p>

        {/* Honest ONNX Local Detector Notice */}
        <div className="rounded-xl border border-[#B78D68]/35 bg-[#F7F5ED] p-3 text-xs text-[#3E5246] space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-[#8C623D]">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('cv.demoDetectorBadge')}</span>
          </div>
          <p>{t('cv.demoDetectorNote')}</p>
        </div>

        {/* Actions: Separate Camera + Gallery Upload (Android/iOS friendly) + Demo Sample */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <label
            htmlFor={cameraInputId}
            data-testid="upload-camera-label"
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-[#263F35] px-4 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B]"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            <span>{t('cv.takeCameraBtn')}</span>
          </label>
          <input
            id={cameraInputId}
            data-testid="upload-camera-input"
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
          />

          <label
            htmlFor={galleryInputId}
            data-testid="upload-gallery-label"
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[#263F35]/25 bg-[#F7F5ED] px-4 py-2.5 text-sm font-medium text-[#263F35] transition-colors hover:bg-[#EAE9DD]"
          >
            <Image className="h-4 w-4" aria-hidden="true" />
            <span>{t('cv.pickGalleryBtn')}</span>
          </label>
          <input
            id={galleryInputId}
            data-testid="upload-gallery-input"
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
          />

          <button
            type="button"
            disabled={processing}
            onClick={() => void handleDemoClick()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2.5 text-xs sm:text-sm font-medium text-[#3E5246] transition-colors hover:bg-[#EAE9DD] disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            <span>{t('cv.addDemoPhotoBtn')}</span>
          </button>
        </div>

        {processing && (
          <p className="text-xs font-medium text-[#263F35]">
            {t('cv.compressingNotice')}
          </p>
        )}
      </div>

      {/* Captured Photos with Bounding Box Overlays */}
      {photos.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[#263F35]">
            {t('cv.photosCapturedTitle', { count: photos.length })}
          </h4>

          <div className="grid gap-4 grid-cols-1">
            {photos.map((photo, photoIdx) => {
              const info = renderDetectionBadge(photo);
              return (
                <figure
                  key={photo.id}
                  className="overflow-hidden rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED]"
                >
                  <div className="relative aspect-[3/2] w-full overflow-hidden bg-[#EAE9DD]">
                    <img
                      src={photo.data_url}
                      alt={`${isLogistics ? t('cv.logisticsTitle') : t('cv.descentTitle')} #${photoIdx + 1}`}
                      className="h-full w-full object-cover"
                    />

                    {/* Bounding Box Overlay */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                    >
                      {photo.detections.map((det, idx) => {
                        const [x, y, w, h] = det.bbox;
                        const color = BOX_COLORS[idx % BOX_COLORS.length];
                        const pct = Math.round(det.confidence * 100);
                        const alignRight = x + w > 0.78;
                        const placeInsideTop = y < 0.1;
                        return (
                          <div
                            key={det.id}
                            style={{
                              left: `${x * 100}%`,
                              top: `${y * 100}%`,
                              width: `${w * 100}%`,
                              height: `${h * 100}%`,
                              borderColor: color,
                            }}
                            className="absolute border-2 rounded-sm"
                          >
                            <span
                              style={{ backgroundColor: color }}
                              className={`absolute ${
                                alignRight ? 'right-0' : 'left-0'
                              } ${
                                placeInsideTop ? 'top-0' : 'bottom-full'
                              } px-1.5 py-0.5 text-[10px] font-semibold leading-tight text-[#F7F5ED] whitespace-nowrap rounded-xs`}
                            >
                              {t(`wasteClasses.${det.class_name}`)} {pct}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <figcaption className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs text-[#3E5246]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold text-[#263F35]">
                        {info.summary}
                      </span>
                      <span
                        data-testid="photo-detection-mode"
                        className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${info.tone}`}
                      >
                        {info.badge}
                      </span>
                      <span className="font-mono text-[11px] text-[#607565]">
                        {photo.width}×{photo.height}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => void onRemovePhoto(photo.id)}
                      aria-label={`${t('cv.removePhotoBtn')} #${photoIdx + 1}`}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-[#607565] hover:bg-[#EAE9DD] hover:text-[#8C3B2B] shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('cv.removePhotoBtn')}</span>
                    </button>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
