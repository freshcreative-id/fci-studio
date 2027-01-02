"use client"

import type { DragEvent } from "react"
import { FormEvent, Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import {
  ArrowDownToLineIcon,
  BookmarkPlusIcon,
  CheckCircle2Icon,
  CheckIcon,
  CopyPlusIcon,
  EraserIcon,
  EyeIcon,
  EyeOffIcon,
  FolderOpenIcon,
  ImagePlusIcon,
  LanguagesIcon,
  LassoSelectIcon,
  Layers3Icon,
  LoaderCircleIcon,
  Maximize2Icon,
  MoveIcon,
  PaintbrushIcon,
  PlayIcon,
  PlusIcon,
  RedoIcon,
  RotateCcwIcon,
  ScissorsIcon,
  SettingsIcon,
  SparklesIcon,
  SquareIcon,
  Trash2Icon,
  UndoIcon,
  WandSparklesIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { SlashPromptTextarea } from "@/components/slash-prompt-textarea"

const RegionEditor = lazy(() =>
  import("@/components/region-editor").then((m) => ({ default: m.RegionEditor }))
)
import {
  EdgeEraserToolbar,
  type InlineEraserBinding,
  useInlineEdgeEraser,
} from "@/components/subject-eraser-dialog"
import { UpdateButton } from "@/components/update-button"
import { ChangelogButton } from "@/components/changelog-button"
import { LanWorkerPanel } from "@/components/lan-worker-panel"
import {
  isTauriRuntime,
  tauriLoadConnectionSettings,
  tauriProxyOpenAiDescribeStyle,
  tauriProxyOpenAiImages,
  tauriRunUpscale,
  tauriSaveConnectionSettings,
} from "@/lib/tauri-bridge"
import { LogButton } from "@/components/log-button"
import { SystemMonitorBadge } from "@/components/system-monitor-badge"
import { logAppEvent, maskApiKey } from "@/lib/app-logger"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { type GeneratedImage } from "@/lib/image-request"
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_KEY,
  LOCALE_OPTIONS,
  LOCALE_STORAGE_KEY,
  getDocumentLang,
  isCjkLocale,
  pluralSuffix,
  resolveLocale,
  resolveLocaleFrom,
  studioMessages,
  studioPromptPresets,
  t,
  type Locale,
  type StudioMessages,
} from "@/lib/i18n"
import {
  clearCachedStudioResult,
  compactDataUrlsToBlobUrls,
  pruneUnusedManagedBlobUrls,
  readCachedReferences,
  readCachedStudioResult,
  writeCachedReferences,
  writeCachedStudioResult,
} from "@/lib/result-cache"
import { cutoutOriginalSubjectDataUrl } from "@/lib/subject-composite"
import { harmonizeSubjectWithBackground, type ForegroundFit } from "@/lib/color-harmonize"
import {
  applyHighlightsToCanvas,
  buildHighlightTableValues,
  clearCastShadowCache,
  compositeLayeredResult,
  DEFAULT_SHADOW_SETTINGS,
  generateSubjectShadowLayer,
  hasCastShadowCache,
  renderBlurredShadowDataUrl,
  renderCastShadowFast,
  resolveLayerOrder,
  type ExtraImageLayer,
  type ExtraLayerBlendMode,
  type ShadowSettings,
} from "@/lib/shadow-layer"
import { getRegionEditCopy, type RegionEditAction } from "@/lib/region-edit"
import { expandSlashCommands } from "@/lib/slash-commands"
import { createFillSession } from "@/lib/generative-fill"
import { cn, blobToDataUrl, compressStyleReferenceFile, loadImageBitmap } from "@/lib/utils"
import packageJson from "../../package.json"

const MAX_UPLOADS = 40
const MAX_FILE_SIZE = 20 * 1024 * 1024
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"])
const DEFAULT_ENDPOINT = "https://api.openai.com/v1"
const CONNECTION_PREFERENCES_KEY = "imgx.connectionPreferences"
const CUSTOM_PRESETS_KEY = "fci.customPresets"
const OUTPUT_PREFERENCES_KEY = "fci.outputPreferences"
const LEGACY_API_KEY_KEY = "imgx.apiKey"
const LEGACY_REMEMBER_KEY_KEY = "imgx.rememberKey"
const LEGACY_ENDPOINT_KEY = "imgx.endpoint"
const CUSTOM_SIZE_OPTION_VALUE = "custom"
const DEFAULT_SIZE = "auto"
const DEFAULT_CUSTOM_SIZE = "1280x720"
const MIN_CUSTOM_DIMENSION = 64
const MAX_CUSTOM_DIMENSION = 8192
const PRESET_SIZE_VALUES = [
  "auto",
  "1024x1024",
  "1536x1024",
  "1024x1536",
  "2048x2048",
  "2048x1152",
  "3840x2160",
  "2160x3840",
] as const

type RemixRecipeId = "retouch" | "upscale" | "inpaint"
type CanvasViewMode = "original" | "compare" | "result"

type WorkflowCopy = {
  continueGeneration: string
  continueHint: string
  copyPrompt: string
  copyPromptFailed: string
  copyPromptSuccess: string
  generationSkeletonTitle: string
  recipeSuccess: string
  recipesHint: string
  recipesTitle: string
  selected: string
  stageFailed: string
  startFresh: string
  startFreshHint: string
  selectHint: string
  selectAll: string
  clearSelection: string
  selectPhotoAria: string
  toggleBatchAria: string
  selectPhotoRequired: string
  recipes: Record<RemixRecipeId, {
    description: string
    instruction: string
    title: string
  }>
}

const workflowCopies: Record<Locale, WorkflowCopy> = {
  en: {
    continueGeneration: "Continue from result image",
    continueHint: "Continue from result.",
    startFresh: "Start fresh",
    startFreshHint: "Regenerate from the original uploaded photo instead of the result.",
    selectHint: "Click a photo = select 1 · Tick = batch",
    selectAll: "All",
    clearSelection: "Reset",
    selectPhotoAria: "Select {name}",
    toggleBatchAria: "Toggle batch for {name}",
    selectPhotoRequired: "Select at least one photo first.",
    copyPrompt: "Copy prompt",
    copyPromptFailed: "Could not copy the prompt.",
    copyPromptSuccess: "Prompt copied.",
    generationSkeletonTitle: "Composing candidates",
    recipeSuccess: "Recipe added to the prompt. Generate continues from the image on the canvas.",
    recipesTitle: "Creative move prompt",
    recipesHint: "Adds a prepared prompt; Generate continues from the image on the canvas.",
    selected: "Selected",
    stageFailed: "Could not prepare this image for the next version.",
    recipes: {
      retouch: {
        title: "Polish",
        description: "Clean artifacts, sharpen material, and make it campaign-ready.",
        instruction:
          "Retouch the source image for commercial delivery. Remove artifacts, improve edges and material realism, balance reflections, and keep the original composition recognizable.",
      },
      upscale: {
        title: "Upscale",
        description: "Turn the selected result into a cleaner hero visual.",
        instruction:
          "Recreate the source image as a high-end hero image with sharper detail, cleaner surfaces, deeper contrast, and premium studio lighting. Do not change the core product identity.",
      },
      inpaint: {
        title: "Repair details",
        description: "Repair weak or inconsistent details while everything else stays stable.",
        instruction:
          "Use the source image as context for a targeted redraw. Keep the untouched areas stable, then improve only the weak or inconsistent details with natural blending.",
      },
    },
  },
  zh: {
    continueGeneration: "从这张图继续生成",
    continueHint: "生成会基于画布上的当前版本继续。用撤销可回到上一步。",
    startFresh: "从头开始",
    startFreshHint: "只按提示词生成，不使用画布上的图片。",
    selectHint: "点击照片 = 选中 1 张 · 勾选 = 批量",
    selectAll: "全部",
    clearSelection: "重置",
    selectPhotoAria: "选择 {name}",
    toggleBatchAria: "切换 {name} 批量",
    selectPhotoRequired: "请先选择至少一张照片。",
    copyPrompt: "复制提示词",
    copyPromptFailed: "无法复制提示词。",
    copyPromptSuccess: "提示词已复制。",
    generationSkeletonTitle: "正在组织候选图",
    recipeSuccess: "已将动作加入提示词。生成会从画布上的图片继续。",
    recipesTitle: "二创动作提示词",
    recipesHint: "会追加预制提示词；生成会从画布上的图片继续。",
    selected: "已选中",
    stageFailed: "无法为下一版本准备这张图片。",
    recipes: {
      retouch: {
        title: "精修",
        description: "清理瑕疵、强化材质，让画面可交付。",
        instruction:
          "对创作源图进行商业级精修。移除伪影，优化边缘和材质真实感，平衡反光与阴影，同时保持原始构图可识别。",
      },
      upscale: {
        title: "高清放大",
        description: "把选中图升级成更干净的主视觉。",
        instruction:
          "将创作源图重塑为高端主视觉：细节更锐利，表面更干净，对比更深，使用高级影棚光效；不要改变核心产品身份。",
      },
      inpaint: {
        title: "细节修复",
        description: "修复薄弱或不一致的细节，其余区域保持不变。",
        instruction:
          "以创作源图作为上下文进行局部重绘。保持不需要修改的区域稳定，只修复薄弱或不一致的细节，并保证自然融合。",
      },
    },
  },
  "zh-TW": {
    continueGeneration: "從這張圖繼續生成",
    continueHint: "生成會以畫布上的目前版本繼續。用復原可回到上一步。",
    startFresh: "從頭開始",
    startFreshHint: "只依提示詞生成，不使用畫布上的圖片。",
    selectHint: "點擊照片 = 選取 1 張 · 勾選 = 批次",
    selectAll: "全部",
    clearSelection: "重設",
    selectPhotoAria: "選取 {name}",
    toggleBatchAria: "切換 {name} 批次",
    selectPhotoRequired: "請先選擇至少一張照片。",
    copyPrompt: "複製提示詞",
    copyPromptFailed: "無法複製提示詞。",
    copyPromptSuccess: "提示詞已複製。",
    generationSkeletonTitle: "正在組織候選圖",
    recipeSuccess: "已將動作加入提示詞。生成會從畫布上的圖片繼續。",
    recipesTitle: "二創動作提示詞",
    recipesHint: "會追加預製提示詞；生成會從畫布上的圖片繼續。",
    selected: "已選取",
    stageFailed: "無法為下一版本準備這張圖片。",
    recipes: {
      retouch: {
        title: "精修",
        description: "清理瑕疵、強化材質，讓畫面可交付。",
        instruction:
          "對創作源圖進行商業級精修。移除偽影，優化邊緣和材質真實感，平衡反光與陰影，同時保持原始構圖可識別。",
      },
      upscale: {
        title: "高清放大",
        description: "把選中圖升級成更乾淨的主視覺。",
        instruction:
          "將創作源圖重塑為高端主視覺：細節更銳利，表面更乾淨，對比更深，使用高級影棚光效；不要改變核心產品身份。",
      },
      inpaint: {
        title: "細節修復",
        description: "修復薄弱或不一致的細節，其餘區域保持不變。",
        instruction:
          "以創作源圖作為上下文進行局部重繪。保持不需要修改的區域穩定，只修復薄弱或不一致的細節，並保證自然融合。",
      },
    },
  },
  ja: {
    continueGeneration: "この画像から続けて生成",
    continueHint: "生成はキャンバス上の現在のバージョンから続きます。戻すには「元に戻す」を使います。",
    startFresh: "最初から生成",
    startFreshHint: "キャンバスの画像を使わず、プロンプトだけで生成します。",
    selectHint: "写真をクリックで 1 枚選択・チェックで一括",
    selectAll: "すべて",
    clearSelection: "リセット",
    selectPhotoAria: "{name} を選択",
    toggleBatchAria: "{name} の一括選択を切り替え",
    selectPhotoRequired: "先に写真を 1 枚以上選択してください。",
    copyPrompt: "プロンプトをコピー",
    copyPromptFailed: "プロンプトをコピーできませんでした。",
    copyPromptSuccess: "プロンプトをコピーしました。",
    generationSkeletonTitle: "候補を作成中",
    recipeSuccess: "操作をプロンプトに追加しました。生成はキャンバスの画像から続きます。",
    recipesTitle: "クリエイティブ操作プロンプト",
    recipesHint: "用意済みのプロンプトを追加します。生成はキャンバスの画像から続きます。",
    selected: "選択済み",
    stageFailed: "この画像を次のバージョン用に準備できませんでした。",
    recipes: {
      retouch: {
        title: "仕上げ",
        description: "アーティファクトを整え、素材感を強化して納品向けにします。",
        instruction:
          "ソース画像を商用納品向けにレタッチします。アーティファクトを除去し、エッジと素材のリアリティを高め、反射を整えつつ、元の構図が認識できる状態を保ってください。",
      },
      upscale: {
        title: "高解像度化",
        description: "選択結果をよりクリーンなヒーロービジュアルにします。",
        instruction:
          "ソース画像を高品質なヒーロー画像として再構成します。ディテールをよりシャープに、表面をよりクリーンに、コントラストを深くし、上質なスタジオライティングを加えてください。商品の核となる個性は変えないでください。",
      },
      inpaint: {
        title: "ディテール修正",
        description: "弱い・不整合なディテールだけを直し、他はそのまま保ちます。",
        instruction:
          "ソース画像を文脈として局所的な再描画を行います。変更しない領域は安定させ、弱い部分や不自然な細部だけを自然になじむよう改善してください。",
      },
    },
  },
  ko: {
    continueGeneration: "이 이미지에서 이어서 생성",
    continueHint: "생성은 캔버스의 현재 버전에서 이어집니다. 되돌리기로 이전 단계로 갈 수 있습니다.",
    startFresh: "처음부터 생성",
    startFreshHint: "캔버스 이미지 없이 프롬프트만으로 생성합니다.",
    selectHint: "사진 클릭 = 1장 선택 · 체크 = 일괄",
    selectAll: "전체",
    clearSelection: "초기화",
    selectPhotoAria: "{name} 선택",
    toggleBatchAria: "{name} 일괄 선택 전환",
    selectPhotoRequired: "먼저 사진을 한 장 이상 선택하세요.",
    copyPrompt: "프롬프트 복사",
    copyPromptFailed: "프롬프트를 복사할 수 없습니다.",
    copyPromptSuccess: "프롬프트를 복사했습니다.",
    generationSkeletonTitle: "후보 구성 중",
    recipeSuccess: "동작을 프롬프트에 추가했습니다. 생성은 캔버스 이미지에서 이어집니다.",
    recipesTitle: "크리에이티브 동작 프롬프트",
    recipesHint: "준비된 프롬프트를 추가합니다. 생성은 캔버스 이미지에서 이어집니다.",
    selected: "선택됨",
    stageFailed: "이 이미지를 다음 버전용으로 준비하지 못했습니다.",
    recipes: {
      retouch: {
        title: "보정",
        description: "아티팩트를 정리하고 소재감을 선명하게 해 캠페인에 맞춥니다.",
        instruction:
          "소스 이미지를 상업 납품 수준으로 보정하세요. 아티팩트를 제거하고 경계와 소재 현실감을 개선하며 반사를 균형 있게 조정하되 원래 구도는 알아볼 수 있게 유지하세요.",
      },
      upscale: {
        title: "업스케일",
        description: "선택 결과를 더 깔끔한 히어로 비주얼로 만듭니다.",
        instruction:
          "소스 이미지를 고급 히어로 이미지로 재구성하세요. 디테일을 더 선명하게, 표면을 더 깨끗하게, 대비를 더 깊게 만들고 프리미엄 스튜디오 조명을 적용하세요. 핵심 제품 정체성은 바꾸지 마세요.",
      },
      inpaint: {
        title: "디테일 보정",
        description: "약하거나 어긋난 디테일만 고치고 나머지는 그대로 유지합니다.",
        instruction:
          "소스 이미지를 맥락으로 특정 영역을 다시 그리세요. 수정하지 않는 영역은 안정적으로 유지하고 약하거나 일관되지 않은 디테일만 자연스럽게 개선하세요.",
      },
    },
  },
  es: {
    continueGeneration: "Continuar desde esta imagen",
    continueHint: "La generación continúa desde la versión del lienzo. Usa Deshacer para volver.",
    startFresh: "Empezar de cero",
    startFreshHint: "Genera solo con el prompt, sin la imagen del lienzo.",
    selectHint: "Clic en una foto = seleccionar 1 · Marcar = lote",
    selectAll: "Todas",
    clearSelection: "Limpiar",
    selectPhotoAria: "Seleccionar {name}",
    toggleBatchAria: "Alternar lote de {name}",
    selectPhotoRequired: "Selecciona al menos una foto.",
    copyPrompt: "Copiar prompt",
    copyPromptFailed: "No se pudo copiar el prompt.",
    copyPromptSuccess: "Prompt copiado.",
    generationSkeletonTitle: "Componiendo candidatos",
    recipeSuccess: "Movimiento añadido al prompt. La generación continúa desde la imagen del lienzo.",
    recipesTitle: "Prompt de movimiento creativo",
    recipesHint: "Añade un prompt preparado; la generación continúa desde la imagen del lienzo.",
    selected: "Seleccionada",
    stageFailed: "No se pudo preparar esta imagen para la siguiente versión.",
    recipes: {
      retouch: {
        title: "Pulir",
        description: "Limpia artefactos, afina materiales y deja la imagen lista para campaña.",
        instruction:
          "Retoca la imagen fuente para entrega comercial. Elimina artefactos, mejora bordes y realismo de materiales, equilibra reflejos y mantén reconocible la composición original.",
      },
      upscale: {
        title: "Ampliar",
        description: "Convierte el resultado elegido en un hero visual más limpio.",
        instruction:
          "Recrea la imagen fuente como una imagen hero de alta gama con más detalle, superficies limpias, contraste profundo e iluminación de estudio premium. No cambies la identidad central del producto.",
      },
      inpaint: {
        title: "Reparar detalles",
        description: "Corrige detalles débiles o incoherentes y mantén el resto estable.",
        instruction:
          "Usa la imagen fuente como contexto para un redibujo localizado. Mantén estables las zonas no modificadas y mejora solo los detalles débiles o inconsistentes con una integración natural.",
      },
    },
  },
  fr: {
    continueGeneration: "Continuer depuis cette image",
    continueHint: "La génération repart de la version affichée. Utilisez Annuler pour revenir.",
    startFresh: "Repartir de zéro",
    startFreshHint: "Génère uniquement à partir du prompt, sans l’image affichée.",
    selectHint: "Clic sur une photo = sélectionner 1 · Cocher = lot",
    selectAll: "Tout",
    clearSelection: "Effacer",
    selectPhotoAria: "Sélectionner {name}",
    toggleBatchAria: "Basculer le lot de {name}",
    selectPhotoRequired: "Sélectionnez d'abord au moins une photo.",
    copyPrompt: "Copier le prompt",
    copyPromptFailed: "Impossible de copier le prompt.",
    copyPromptSuccess: "Prompt copié.",
    generationSkeletonTitle: "Composition des candidats",
    recipeSuccess: "Action ajoutée au prompt. La génération continue depuis l’image affichée.",
    recipesTitle: "Prompt d'action créative",
    recipesHint: "Ajoute un prompt préparé ; la génération continue depuis l’image affichée.",
    selected: "Sélectionné",
    stageFailed: "Impossible de préparer cette image pour la version suivante.",
    recipes: {
      retouch: {
        title: "Finition",
        description: "Nettoyez les artefacts, affinez les matières et préparez l'image pour campagne.",
        instruction:
          "Retouchez l’image source pour une livraison commerciale. Supprimez les artefacts, améliorez les bords et le réalisme des matières, équilibrez les reflets et gardez la composition originale reconnaissable.",
      },
      upscale: {
        title: "Haute définition",
        description: "Transformez le résultat choisi en visuel hero plus propre.",
        instruction:
          "Recréez l’image source comme un visuel hero haut de gamme avec plus de détail, des surfaces plus propres, un contraste plus profond et un éclairage studio premium. Ne changez pas l'identité centrale du produit.",
      },
      inpaint: {
        title: "Réparer les détails",
        description: "Corrigez les détails faibles ou incohérents, le reste reste stable.",
        instruction:
          "Utilisez l’image source comme contexte pour une retouche localisée. Gardez les zones intactes stables, puis améliorez seulement les détails faibles ou incohérents avec une intégration naturelle.",
      },
    },
  },
  de: {
    continueGeneration: "Von diesem Bild fortsetzen",
    continueHint: "Die Generierung setzt bei der Version auf der Arbeitsfläche fort. Mit Rückgängig gehst du zurück.",
    startFresh: "Neu starten",
    startFreshHint: "Nur mit dem Prompt generieren, ohne das Bild auf der Arbeitsfläche.",
    selectHint: "Foto anklicken = 1 auswählen · Ankreuzen = Stapel",
    selectAll: "Alle",
    clearSelection: "Zurücksetzen",
    selectPhotoAria: "{name} auswählen",
    toggleBatchAria: "Stapel für {name} umschalten",
    selectPhotoRequired: "Wähle zuerst mindestens ein Foto aus.",
    copyPrompt: "Prompt kopieren",
    copyPromptFailed: "Prompt konnte nicht kopiert werden.",
    copyPromptSuccess: "Prompt kopiert.",
    generationSkeletonTitle: "Kandidaten werden erstellt",
    recipeSuccess: "Aktion zum Prompt hinzugefügt. Die Generierung setzt beim Bild auf der Arbeitsfläche fort.",
    recipesTitle: "Prompt für kreative Aktionen",
    recipesHint: "Fügt einen vorbereiteten Prompt hinzu; die Generierung setzt beim Bild auf der Arbeitsfläche fort.",
    selected: "Ausgewählt",
    stageFailed: "Dieses Bild konnte nicht für die nächste Version vorbereitet werden.",
    recipes: {
      retouch: {
        title: "Feinschliff",
        description: "Artefakte bereinigen, Material schärfen und kampagnenreif machen.",
        instruction:
          "Retuschiere das Quellbild für die kommerzielle Auslieferung. Entferne Artefakte, verbessere Kanten und Materialrealismus, balanciere Reflexionen und halte die ursprüngliche Komposition erkennbar.",
      },
      upscale: {
        title: "Upscale",
        description: "Das gewählte Ergebnis in ein saubereres Hero-Visual verwandeln.",
        instruction:
          "Erstelle das Quellbild als hochwertiges Hero-Bild neu: schärfere Details, sauberere Oberflächen, tieferer Kontrast und Premium-Studiolicht. Die zentrale Produktidentität darf nicht verändert werden.",
      },
      inpaint: {
        title: "Details reparieren",
        description: "Schwache oder inkonsistente Details korrigieren, alles andere bleibt stabil.",
        instruction:
          "Nutze das Quellbild als Kontext für eine gezielte lokale Neuzeichnung. Unveränderte Bereiche stabil halten und nur schwache oder inkonsistente Details natürlich verbessern.",
      },
    },
  },
  pt: {
    continueGeneration: "Continuar desta imagem",
    continueHint: "A geração continua a partir da versão na tela. Use Desfazer para voltar.",
    startFresh: "Começar do zero",
    startFreshHint: "Gera apenas com o prompt, sem a imagem na tela.",
    selectHint: "Clique na foto = selecionar 1 · Marcar = lote",
    selectAll: "Todas",
    clearSelection: "Redefinir",
    selectPhotoAria: "Selecionar {name}",
    toggleBatchAria: "Alternar lote de {name}",
    selectPhotoRequired: "Selecione pelo menos uma foto primeiro.",
    copyPrompt: "Copiar prompt",
    copyPromptFailed: "Não foi possível copiar o prompt.",
    copyPromptSuccess: "Prompt copiado.",
    generationSkeletonTitle: "Compondo candidatos",
    recipeSuccess: "Movimento adicionado ao prompt. A geração continua a partir da imagem na tela.",
    recipesTitle: "Prompt de movimento criativo",
    recipesHint: "Adiciona um prompt pronto; a geração continua a partir da imagem na tela.",
    selected: "Selecionada",
    stageFailed: "Não foi possível preparar esta imagem para a próxima versão.",
    recipes: {
      retouch: {
        title: "Polir",
        description: "Limpe artefatos, refine materiais e deixe pronto para campanha.",
        instruction:
          "Retoque a imagem fonte para entrega comercial. Remova artefatos, melhore bordas e realismo dos materiais, equilibre reflexos e mantenha a composição original reconhecível.",
      },
      upscale: {
        title: "Ampliar",
        description: "Transforme o resultado selecionado em um hero visual mais limpo.",
        instruction:
          "Recrie a imagem fonte como uma imagem hero de alto nível com mais detalhe, superfícies mais limpas, contraste profundo e iluminação de estúdio premium. Não altere a identidade central do produto.",
      },
      inpaint: {
        title: "Reparar detalhes",
        description: "Corrija detalhes fracos ou inconsistentes e mantenha o resto estável.",
        instruction:
          "Use a imagem fonte como contexto para um redesenho localizado. Mantenha estáveis as áreas intactas e melhore apenas detalhes fracos ou inconsistentes com integração natural.",
      },
    },
  },
}

const remixRecipeItems: {
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
  id: RemixRecipeId
}[] = [
  { icon: PaintbrushIcon, id: "retouch" },
  { icon: Maximize2Icon, id: "upscale" },
  { icon: ScissorsIcon, id: "inpaint" },
]

const modelItems = [
  { label: "gpt-image-2.6-sunburst", value: "gpt-image-2.6-sunburst" },
  { label: "gpt-image-2 (default)", value: "gpt-image-2" },
  { label: "gpt-image-2-2026-04-21", value: "gpt-image-2-2026-04-21" },
]

type PresetSizeValue = (typeof PRESET_SIZE_VALUES)[number]
type SizeValue = PresetSizeValue | (string & {})
type SizeSelectValue = PresetSizeValue | typeof CUSTOM_SIZE_OPTION_VALUE

function getGenerationErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

type ImageUsage = {
  input_tokens?: number
  output_tokens?: number
  total_tokens?: number
  input_tokens_details?: {
    text_tokens?: number
    image_tokens?: number
  }
}

function formatGenerationCost(usage?: ImageUsage): string {
  if (!usage) {
    return "—"
  }

  const textInput = usage.input_tokens_details?.text_tokens ?? 0
  const imageInput = usage.input_tokens_details?.image_tokens ?? 0
  const fallbackInput = textInput + imageInput > 0 ? 0 : (usage.input_tokens ?? 0)
  const outputTokens = usage.output_tokens ?? 0

  if (textInput + imageInput + fallbackInput + outputTokens === 0) {
    return usage.total_tokens ? `${usage.total_tokens} tok` : "—"
  }

  const usd =
    (textInput * 5) / 1_000_000 +
    ((imageInput + fallbackInput) * 10) / 1_000_000 +
    (outputTokens * 40) / 1_000_000

  const idr = Math.round(usd * 16_000)
  return `~$${usd.toFixed(3)} (Rp ${idr.toLocaleString("id-ID")})`
}

type LayerAdjustments = {
  brightness: number
  highlights: number
  contrast: number
  saturation: number
  warmth: number
  blur: number
  vignette: number
}

const DEFAULT_ADJUSTMENTS: LayerAdjustments = {
  brightness: 100,
  highlights: 0,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  blur: 0,
  vignette: 0,
}

function getTemperatureGains(warmth: number): [number, number, number] {
  const t = warmth / 100
  return [1 + t * 0.28, 1 + t * 0.05, 1 - t * 0.36]
}

function applyTemperatureToCanvas(
  ctx: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  warmth: number
) {
  if (warmth === 0) return
  const [rGain, gGain, bGain] = getTemperatureGains(warmth)
  const rLut = new Uint8ClampedArray(256)
  const gLut = new Uint8ClampedArray(256)
  const bLut = new Uint8ClampedArray(256)
  for (let i = 0; i < 256; i += 1) {
    rLut[i] = Math.round(i * rGain)
    gLut[i] = Math.round(i * gGain)
    bLut[i] = Math.round(i * bGain)
  }
  const imgData = ctx.getImageData(0, 0, width, height)
  const data = imgData.data
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    data[i] = rLut[data[i]]
    data[i + 1] = gLut[data[i + 1]]
    data[i + 2] = bLut[data[i + 2]]
  }
  ctx.putImageData(imgData, 0, 0)
}

function buildCssFilter(
  adj: LayerAdjustments,
  tempFilterId?: string,
  hlFilterId?: string
): string | undefined {
  if (
    adj.brightness === 100 &&
    adj.highlights === 0 &&
    adj.contrast === 100 &&
    adj.saturation === 100 &&
    adj.warmth === 0 &&
    adj.blur === 0
  ) {
    return undefined
  }
  const parts = [
    `brightness(${adj.brightness}%)`,
    `contrast(${adj.contrast}%)`,
    `saturate(${adj.saturation}%)`,
  ]
  if (adj.highlights !== 0 && hlFilterId) {
    parts.push(`url(#${hlFilterId})`)
  }
  if (adj.warmth !== 0 && tempFilterId) {
    parts.push(`url(#${tempFilterId})`)
  }
  if (adj.blur > 0) {
    parts.push(`blur(${adj.blur}px)`)
  }
  return parts.join(" ")
}

const DEFAULT_LAYER_ADJUSTMENTS = {
  all: { ...DEFAULT_ADJUSTMENTS },
  subject: { ...DEFAULT_ADJUSTMENTS },
  background: { ...DEFAULT_ADJUSTMENTS },
}

type StudioResponse = {
  endpoint: string
  generation: number
  images: (GeneratedImage & {
    backgroundLayerSrc?: string
    subjectLayerSrc?: string
    rawSubjectLayerSrc?: string
    shadowLayerSrc?: string
    shadowSettings?: ShadowSettings
    shadowEditedManually?: boolean
    shadowUnblurredSrc?: string
    shadowOriginalSrc?: string
    subjectFit?: ForegroundFit | null
    backgroundOffset?: { x: number; y: number }
    subjectOffset?: { x: number; y: number }
    extraLayers?: ExtraImageLayer[]
    layerOrder?: string[]
    layerNames?: Record<string, string>
    subjectEnabled?: boolean
    backgroundEnabled?: boolean
    layerAdjustments?: typeof DEFAULT_LAYER_ADJUSTMENTS
    isDraft?: boolean
    draftReason?: string
  })[]
  model: string
  outputFormat: string
  prompt: string
  quality: string
  requestedCount: number
  size: string
  usage?: ImageUsage
}

type ShadowLiveJob = {
  subjectSrc: string
  settings: ShadowSettings
  historyKey: string
  imageIndex: number
}

let nextExtraLayerSeq = 1
function createExtraLayerId(existingLayers: readonly { id: string }[] = []) {
  const used = new Set(existingLayers.map((l) => l.id))
  while (used.has(`layer-${nextExtraLayerSeq}`)) {
    nextExtraLayerSeq += 1
  }
  const id = `layer-${nextExtraLayerSeq}`
  nextExtraLayerSeq += 1
  return id
}

async function isBlankBlackImage(dataUrl: string): Promise<boolean> {
  const bitmap = await loadImageBitmap(dataUrl)
  const canvas = new OffscreenCanvas(64, 64)
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return false
    ctx.drawImage(bitmap, 0, 0, 64, 64)
    const data = ctx.getImageData(0, 0, 64, 64).data
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 4 || data[i + 1] > 4 || data[i + 2] > 4) {
        return false
      }
    }
    return true
  } finally {
    bitmap.close()
    canvas.width = 0
    canvas.height = 0
  }
}

async function upscaleWithBlankGuard(
  imageUrl: string,
  scale: 2 | 4
): Promise<{ dataUrl?: string; error?: string }> {
  const inputBlob = await fetch(imageUrl).then((r) => r.blob())
  const inputBytes = new Uint8Array(await inputBlob.arrayBuffer())
  const isLowMemDevice =
    typeof navigator !== "undefined" &&
    "deviceMemory" in navigator &&
    typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === "number" &&
    ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4
  const tiles = isLowMemDevice ? [64, 32] : [128, 64, 32]
  let lastError = "AI enhance skipped."

  for (const tile of tiles) {
    let outBlob: Blob | null = null
    try {
      const tauriOut = await tauriRunUpscale(inputBytes, scale, tile)
      if (tauriOut) {
        outBlob = new Blob([tauriOut.buffer as ArrayBuffer], { type: "image/jpeg" })
      }
    } catch (err) {
      lastError =
        err instanceof Error
          ? err.message
          : typeof err === "string" && err.trim()
            ? err
            : lastError
      continue
    }

    if (!outBlob) {
      const formData = new FormData()
      formData.append("image", inputBlob, "input.png")
      formData.append("scale", String(scale))
      formData.append("tile", String(tile))
      const res = await fetch("/api/upscale", {
        method: "POST",
        body: formData,
      })
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string }
        lastError = errData.error || lastError
        continue
      }
      outBlob = await res.blob()
    }
    if (outBlob.size === 0) continue
    const objectUrl = URL.createObjectURL(outBlob)
    const blank = await isBlankBlackImage(objectUrl).catch(() => false)
    if (!blank) {
      return { dataUrl: objectUrl }
    }
    URL.revokeObjectURL(objectUrl)
    lastError = "AI Enhance GPU returned a blank image on this device; kept original background."
  }
  return {
    error: lastError,
  }
}

type UploadPreview = {
  file: File
  id: string
  url: string
}

type StoredConnectionPreferences = {
  version: 1
  remember: boolean
  apiKey: string
  endpoint: string
}

function formatBytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function selectValue(value: string | null, fallback: string) {
  return value || fallback
}

function isPresetSizeValue(value: string): value is PresetSizeValue {
  return (PRESET_SIZE_VALUES as readonly string[]).includes(value)
}

function getNextSizeMode(value: string | null): SizeSelectValue {
  const nextValue = selectValue(value, DEFAULT_SIZE)

  if (nextValue === CUSTOM_SIZE_OPTION_VALUE || isPresetSizeValue(nextValue)) {
    return nextValue
  }

  return DEFAULT_SIZE
}

function normalizeCustomSize(value: string) {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, "").replace(/×/g, "x")
  const match = /^([1-9]\d{1,4})x([1-9]\d{1,4})$/.exec(normalized)

  if (!match) {
    return ""
  }

  const width = Number(match[1])
  const height = Number(match[2])

  if (
    width < MIN_CUSTOM_DIMENSION ||
    width > MAX_CUSTOM_DIMENSION ||
    height < MIN_CUSTOM_DIMENSION ||
    height > MAX_CUSTOM_DIMENSION
  ) {
    return ""
  }

  return `${width}x${height}`
}

function getWorkflowCopy(locale: Locale) {
  return workflowCopies[locale]
}

function appendRemixInstruction(prompt: string, instruction: string) {
  const trimmedPrompt = prompt.trim()

  if (!trimmedPrompt) {
    return instruction
  }

  if (trimmedPrompt.includes(instruction)) {
    return trimmedPrompt
  }

  return `${trimmedPrompt}\n\n${instruction}`
}

function splitUploadsByLimit(uploads: UploadPreview[], limit: number) {
  return {
    overflow: uploads.slice(limit),
    visible: uploads.slice(0, limit),
  }
}

function buildRequestPrompt(prompt: string, continuesResult: boolean) {
  const trimmedPrompt = prompt.trim()

  if (!continuesResult) {
    return trimmedPrompt
  }

  return [
    "Use the first input image as the base image.",
    "Preserve the overall composition, framing, lighting, styling, and layout unless the request below explicitly asks for changes.",
    `Requested changes:\n${trimmedPrompt}`,
  ].join("\n\n")
}

function getUploadType(outputFormat: string, blobType: string) {
  if (ACCEPTED_TYPES.has(blobType)) {
    return blobType
  }

  if (outputFormat === "jpeg") {
    return "image/jpeg"
  }

  if (outputFormat === "webp") {
    return "image/webp"
  }

  return "image/png"
}

function getUploadExtension(type: string) {
  if (type === "image/jpeg" || type === "image/jpg") {
    return "jpg"
  }

  if (type === "image/webp") {
    return "webp"
  }

  return "png"
}

async function createGeneratedUploadPreview({
  image,
  index,
  locale,
  outputFormat,
}: {
  image: GeneratedImage
  index: number
  locale: Locale
  outputFormat: string
}): Promise<UploadPreview> {
  const response = await fetch(image.src)

  if (!response.ok) {
    throw new Error(getWorkflowCopy(locale).stageFailed)
  }

  const blob = await response.blob()
  const type = getUploadType(outputFormat, blob.type)

  if (blob.size > MAX_FILE_SIZE) {
    throw new Error(t(locale, "exceedsMaxFileSize", { name: `fci-${index + 1}` }))
  }

  const file = new File(
    [blob],
    `fci-remix-${String(index + 1).padStart(2, "0")}.${getUploadExtension(type)}`,
    { type }
  )

  return {
    file,
    id: `${file.name}-${Date.now()}-${crypto.randomUUID()}`,
    url: URL.createObjectURL(file),
  }
}

function getSizeOptions(locale: Locale) {
  return [
    { value: "auto" as const, label: `${t(locale, "aspectSmart")} (auto)` },
    { value: "1024x1024" as const, label: `1024 x 1024 · ${t(locale, "aspectSquare")}` },
    { value: "1536x1024" as const, label: `1536 x 1024 · ${t(locale, "aspectLandscape")} 3:2` },
    { value: "1024x1536" as const, label: `1024 x 1536 · ${t(locale, "aspectPortrait")} 2:3` },
    { value: "2048x2048" as const, label: `2048 x 2048 · 2K ${t(locale, "aspectSquare")}` },
    { value: "2048x1152" as const, label: `2048 x 1152 · 2K ${t(locale, "aspectLandscape")}` },
    { value: "3840x2160" as const, label: `3840 x 2160 · 4K ${t(locale, "aspectLandscape")}` },
    { value: "2160x3840" as const, label: `2160 x 3840 · 4K ${t(locale, "aspectPortrait")}` },
    { value: CUSTOM_SIZE_OPTION_VALUE, label: `${t(locale, "aspectCustom")} · ${DEFAULT_CUSTOM_SIZE}` },
  ]
}

function getQualityItems(locale: Locale) {
  return [
    { label: t(locale, "qualityAuto"), value: "auto" },
    { label: t(locale, "qualityLow"), value: "low" },
    { label: t(locale, "qualityMedium"), value: "medium" },
    { label: t(locale, "qualityHigh"), value: "high" },
  ]
}

function getBackgroundItems(locale: Locale) {
  return [
    { label: t(locale, "backgroundAuto"), value: "auto" },
    { label: t(locale, "backgroundOpaque"), value: "opaque" },
    { label: t(locale, "backgroundTransparent"), value: "transparent" },
  ]
}

function readCookieValue(name: string) {
  const value = document.cookie
    .split("; ")
    .find((item) => item.startsWith(`${name}=`))
    ?.split("=")[1]

  return value ? decodeURIComponent(value) : null
}

function getPreferredClientLocale(): Locale {
  if (typeof window === "undefined") {
    return DEFAULT_LOCALE
  }

  return resolveLocaleFrom(
    localStorage.getItem(LOCALE_STORAGE_KEY),
    readCookieValue(LOCALE_COOKIE_KEY),
    navigator.language,
    document.documentElement.lang
  )
}

function subscribeToLocalePreferenceChange(onStoreChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (!event.key || event.key === LOCALE_STORAGE_KEY) {
      onStoreChange()
    }
  }

  window.addEventListener("storage", handleStorage)

  return () => window.removeEventListener("storage", handleStorage)
}

function readStoredConnectionPreferences(): StoredConnectionPreferences {
  const storedPreferences = localStorage.getItem(CONNECTION_PREFERENCES_KEY)

  if (storedPreferences) {
    try {
      const parsed = JSON.parse(storedPreferences) as Partial<StoredConnectionPreferences>

      if (
        parsed.version === 1 &&
        typeof parsed.remember === "boolean" &&
        typeof parsed.apiKey === "string" &&
        typeof parsed.endpoint === "string"
      ) {
        return {
          version: 1,
          remember: parsed.remember,
          apiKey: parsed.apiKey,
          endpoint: parsed.endpoint.trim() || DEFAULT_ENDPOINT,
        }
      }
    } catch {
      localStorage.removeItem(CONNECTION_PREFERENCES_KEY)
    }
  }

  const remember = localStorage.getItem(LEGACY_REMEMBER_KEY_KEY) === "true"

  return {
    version: 1,
    remember,
    apiKey: remember ? localStorage.getItem(LEGACY_API_KEY_KEY) || "" : "",
    endpoint: remember ? localStorage.getItem(LEGACY_ENDPOINT_KEY)?.trim() || DEFAULT_ENDPOINT : DEFAULT_ENDPOINT,
  }
}

function clearStoredConnectionPreferences() {
  localStorage.removeItem(CONNECTION_PREFERENCES_KEY)
  localStorage.removeItem(LEGACY_API_KEY_KEY)
  localStorage.removeItem(LEGACY_REMEMBER_KEY_KEY)
  localStorage.removeItem(LEGACY_ENDPOINT_KEY)
  void tauriSaveConnectionSettings({ remember: false, apiKey: "", endpoint: DEFAULT_ENDPOINT })
}

function writeStoredConnectionPreferences({
  apiKey,
  endpoint,
}: Pick<StoredConnectionPreferences, "apiKey" | "endpoint">) {
  const preferences: StoredConnectionPreferences = {
    version: 1,
    remember: true,
    apiKey,
    endpoint: endpoint.trim() || DEFAULT_ENDPOINT,
  }

  localStorage.setItem(CONNECTION_PREFERENCES_KEY, JSON.stringify(preferences))
  localStorage.removeItem(LEGACY_API_KEY_KEY)
  localStorage.removeItem(LEGACY_REMEMBER_KEY_KEY)
  localStorage.removeItem(LEGACY_ENDPOINT_KEY)
  void tauriSaveConnectionSettings({
    remember: true,
    apiKey: preferences.apiKey,
    endpoint: preferences.endpoint,
  })
}

function makeSafeSaveFileName(fileName: string): string {
  const cleaned = fileName
    .replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\ufeff<>:"/\\|?*]/g, "_")
    .replace(/^[\s.]+/, "")
    .replace(/[\s.]+(?=\.[^.]+$)/g, "")
    .trim()
  return cleaned || `fci-output-${Date.now()}.png`
}

function makeAsciiFallbackFileName(safeName: string): string {
  const ext = safeName.split(".").pop() || "png"
  const asciiFallback = `${safeName.replace(/[^\w.-]/g, "_") || `fci-output-${Date.now()}`}`
  return asciiFallback.endsWith(`.${ext}`) ? asciiFallback : `fci-output-${Date.now()}.${ext}`
}

export function ImageStudio({ initialLocale = DEFAULT_LOCALE }: { initialLocale?: Locale }) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const styleFileInputRef = useRef<HTMLInputElement>(null)
  const uploadsRef = useRef<UploadPreview[]>([])
  const progressResetTimeoutRef = useRef<number | null>(null)
  const referenceDropDepthRef = useRef(0)
  const browserLocale = useSyncExternalStore(
    subscribeToLocalePreferenceChange,
    getPreferredClientLocale,
    () => initialLocale
  )
  const [localeOverride, setLocaleOverride] = useState<Locale | null>(null)
  const [apiKey, setApiKey] = useState("")
  const [isApiKeyVisible, setIsApiKeyVisible] = useState(false)
  const [isConnectionOpen, setIsConnectionOpen] = useState(false)
  const [openCreativeMenuIndex, setOpenCreativeMenuIndex] = useState<number | null>(null)
  const [regionEditorTarget, setRegionEditorTarget] = useState<{
    image: GeneratedImage
    index: number
  } | null>(null)
  const [isSubjectEraserOpen, setIsSubjectEraserOpen] = useState(false)
  const [isMoveToolActive, setIsMoveToolActive] = useState(false)
  const [preMoveSnapshot, setPreMoveSnapshot] = useState<{
    historyKey: string
    layer: string
    x: number
    y: number
  } | null>(null)
  const [eraserInitialTarget, setEraserInitialTarget] = useState<"subject" | "shadow">("subject")
  const [eraserTargetExtraId, setEraserTargetExtraId] = useState<string | null>(null)
  const [isExtractingStyle, setIsExtractingStyle] = useState(false)
  const [rememberKey, setRememberKey] = useState(false)
  const [hasLoadedPreferences, setHasLoadedPreferences] = useState(false)
  const [customPrompt, setCustomPrompt] = useState<string | null>(null)
  const [selectedPromptPresetIndex, setSelectedPromptPresetIndex] = useState(0)
  const [customPresets, setCustomPresets] = useState<{ id: string; name: string; prompt: string }[]>([])
  const [isSavingPreset, setIsSavingPreset] = useState(false)
  const [confirmDeletePreset, setConfirmDeletePreset] = useState<{
    id: string
    name: string
  } | null>(null)
  const [newPresetName, setNewPresetName] = useState("")
  const [endpoint, setEndpoint] = useState(DEFAULT_ENDPOINT)
  const [model, setModel] = useState("gpt-image-2")
  const [uploads, setUploads] = useState<UploadPreview[]>([])
  const [styleUploads, setStyleUploads] = useState<UploadPreview[]>([])
  const [selectedUploadIds, setSelectedUploadIds] = useState<string[]>([])
  const [activeUploadId, setActiveUploadId] = useState<string | null>(null)
  const [hasLoadedReferencesCache, setHasLoadedReferencesCache] = useState(false)
  const [isReferenceDropActive, setIsReferenceDropActive] = useState(false)
  const [isStyleDropActive, setIsStyleDropActive] = useState(false)
  const [sizeMode, setSizeMode] = useState<SizeSelectValue>(DEFAULT_SIZE)
  const [customSize, setCustomSize] = useState(DEFAULT_CUSTOM_SIZE)
  const [quality, setQuality] = useState("low")
  const [outputFormat, setOutputFormat] = useState("png")
  const [background, setBackground] = useState("auto")
  const [preserveOriginalSubject, setPreserveOriginalSubject] = useState(false)
  const [showOriginalUnderlay, setShowOriginalUnderlay] = useState(false)
  const [isUpdatingShadow, setIsUpdatingShadow] = useState(false)
  const [liveShadow, setLiveShadow] = useState<{
    subjectSrc: string
    settings: ShadowSettings
    previewSrc?: string
  } | null>(null)
  const [liveSubjectOffset, setLiveSubjectOffset] = useState<{
    subjectSrc: string
    x: number
    y: number
  } | null>(null)
  const [liveBackgroundOffset, setLiveBackgroundOffset] = useState<{
    backgroundSrc: string
    x: number
    y: number
  } | null>(null)
  const shadowLiveBusyRef = useRef(false)
  const shadowLivePendingRef = useRef<ShadowLiveJob | null>(null)
  const shadowWarmingRef = useRef<string | null>(null)
  const shadowBakeTimerRef = useRef<number | null>(null)
  const stopRequestedRef = useRef(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isStopping, setIsStopping] = useState(false)
  const [croppingOnly, setCroppingOnly] = useState(false)
  const [isCroppingOnly, setIsCroppingOnly] = useState(false)
  const [progress, setProgress] = useState(0)
  const [generationStatus, setGenerationStatus] = useState("")
  const [historyByRefId, setHistoryByRefId] = useState<
    Record<string, { items: StudioResponse[]; index: number }>
  >({})
  const resultsByRefId = useMemo(() => {
    const next: Record<string, StudioResponse> = {}
    for (const [key, entry] of Object.entries(historyByRefId)) {
      const current = entry.items[entry.index]
      if (current) {
        next[key] = current
      }
    }
    return next
  }, [historyByRefId])
  const [hasLoadedResultCache, setHasLoadedResultCache] = useState(false)
  const [selectedImageIndex, setSelectedImageIndex] = useState(0)
  const [canvasViewMode, setCanvasViewMode] = useState<CanvasViewMode>("result")
  const hasLoadedCanvasViewModeRef = useRef(false)

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("fci.canvasViewMode")
      if (saved === "original" || saved === "compare" || saved === "result") {
        queueMicrotask(() => setCanvasViewMode(saved))
      }
    } catch {
      // ignore storage errors
    } finally {
      hasLoadedCanvasViewModeRef.current = true
    }
  }, [])

  useEffect(() => {
    if (!hasLoadedCanvasViewModeRef.current) {
      return
    }
    try {
      window.localStorage.setItem("fci.canvasViewMode", canvasViewMode)
    } catch {
      // ignore storage errors
    }
  }, [canvasViewMode])
  const [canvasZoom, setCanvasZoom] = useState(1)
  const [sidebarTab, setSidebarTab] = useState<"photos" | "settings">("photos")
  const [rightPanelTab, setRightPanelTab] = useState<"prompt" | "adjust">("prompt")
  const [adjustLayer, setAdjustLayer] = useState<
    "all" | "subject" | "shadow" | "background" | `extra:${string}`
  >("all")
  const [liveExtraLayer, setLiveExtraLayer] = useState<{
    historyKey: string
    layer: ExtraImageLayer
    linkedLayer?: ExtraImageLayer
  } | null>(null)
  const [draggingLayerId, setDraggingLayerId] = useState<string | null>(null)
  const [dragOverLayerId, setDragOverLayerId] = useState<string | null>(null)
  const [renamingLayerId, setRenamingLayerId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState("")
  const addLayerInputRef = useRef<HTMLInputElement | null>(null)
  const [isPreparingLayers, setIsPreparingLayers] = useState(false)
  const [confirmSplitLayers, setConfirmSplitLayers] = useState(false)
  const [isHarmonizing, setIsHarmonizing] = useState(false)
  const [isExportingPsd, setIsExportingPsd] = useState(false)
  const [actualImageSize, setActualImageSize] = useState<string | null>(null)
  const [aiEnhanceBackground, setAiEnhanceBackground] = useState(false)

  useEffect(() => {
    try {
      if (window.localStorage.getItem("fci.aiEnhanceBackground") === "1") {
        queueMicrotask(() => setAiEnhanceBackground(true))
      }
    } catch {
      // ignore storage errors
    }
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem("fci.aiEnhanceBackground", aiEnhanceBackground ? "1" : "0")
    } catch {
      // ignore storage errors
    }
  }, [aiEnhanceBackground])
  const [isSaveMenuOpen, setIsSaveMenuOpen] = useState(false)
  const [saveDirectoryHandle, setSaveDirectoryHandle] = useState<FileSystemDirectoryHandle | null>(
    null
  )
  const [saveFormats, setSaveFormats] = useState<{
    jpeg: boolean
    png: boolean
    webp: boolean
    psd: boolean
  }>({
    jpeg: true,
    png: false,
    webp: false,
    psd: false,
  })
  const [layerAdjustmentsByRefId, setLayerAdjustmentsByRefId] = useState<
    Record<
      string,
      {
        all: LayerAdjustments
        subject: LayerAdjustments
        background: LayerAdjustments
      }
    >
  >({})
  const stepResultHistory = useCallback((key: string, direction: -1 | 1) => {
    setLiveShadow(null)
    setLiveSubjectOffset(null)
    setLiveExtraLayer(null)
    setHistoryByRefId((current) => {
      const entry = current[key]
      if (!entry) {
        return current
      }
      const nextIndex = Math.min(Math.max(entry.index + direction, 0), entry.items.length - 1)
      if (nextIndex === entry.index) {
        return current
      }
      const nextAdj =
        entry.items[nextIndex]?.images?.[0]?.layerAdjustments ?? DEFAULT_LAYER_ADJUSTMENTS
      setLayerAdjustmentsByRefId((prevAdj) => ({
        ...prevAdj,
        [key]: nextAdj,
      }))
      return { ...current, [key]: { ...entry, index: nextIndex } }
    })
  }, [])
  const [canvasPan, setCanvasPan] = useState({ x: 0, y: 0 })
  const [startFresh, setStartFresh] = useState(false)
  const [skipGeneratedInBatch, setSkipGeneratedInBatch] = useState(true)
  const locale = localeOverride ?? browserLocale
  const text = studioMessages[locale]
  const workflow = getWorkflowCopy(locale)
  const regionEditCopy = getRegionEditCopy(locale)
  const isCjk = isCjkLocale(locale)
  const selectedLocale = LOCALE_OPTIONS.find((item) => item.value === locale) || LOCALE_OPTIONS[0]
  const promptPresets = useMemo(() => studioPromptPresets[locale], [locale])
  const prompt = customPrompt ?? promptPresets[selectedPromptPresetIndex] ?? promptPresets[0]
  const sizeOptions = useMemo(() => getSizeOptions(locale), [locale])
  const customSizeValue = useMemo(() => normalizeCustomSize(customSize), [customSize])
  const isCustomSize = sizeMode === CUSTOM_SIZE_OPTION_VALUE
  const size: SizeValue = isCustomSize ? customSizeValue || customSize.trim() : sizeMode
  const qualityItems = useMemo(() => getQualityItems(locale), [locale])
  const backgroundItems = useMemo(() => getBackgroundItems(locale), [locale])
  const qualityLabelByValue = useMemo(
    () => Object.fromEntries(qualityItems.map((item) => [item.value, item.label])),
    [qualityItems]
  )

  const selectedSizeOption = useMemo(
    () => sizeOptions.find((item) => item.value === sizeMode) || sizeOptions[0],
    [sizeOptions, sizeMode]
  )
  const selectedSizeLabel = isCustomSize
    ? customSizeValue
      ? `${customSizeValue} · ${text.aspectCustom}`
      : text.customAspectDescription
    : selectedSizeOption.label
  const selectedUploads = useMemo(
    () => uploads.filter((upload) => selectedUploadIds.includes(upload.id)),
    [uploads, selectedUploadIds]
  )
  const batchGeneratedCount = useMemo(
    () =>
      selectedUploads.filter((upload) => Boolean(resultsByRefId[upload.id]?.images?.length)).length,
    [resultsByRefId, selectedUploads]
  )
  const effectiveBatchRequestCount =
    selectedUploads.length > 1 && skipGeneratedInBatch
      ? Math.max(0, selectedUploads.length - batchGeneratedCount)
      : Math.max(selectedUploads.length, 1)
  const batchRequestCount = effectiveBatchRequestCount
  const activePreviewUpload = useMemo(
    () =>
      uploads.find((upload) => upload.id === activeUploadId) ??
      selectedUploads[0] ??
      null,
    [activeUploadId, selectedUploads, uploads]
  )
  const displayReferencePreviews = useMemo(() => {
    if (!activePreviewUpload) {
      return []
    }

    return [
      {
        id: activePreviewUpload.id,
        label: activePreviewUpload.file.name,
        url: activePreviewUpload.url,
      },
    ]
  }, [activePreviewUpload])
  const result = useMemo<StudioResponse | null>(() => {
    if (displayReferencePreviews.length === 0) {
      return null
    }

    const matchedResponses = displayReferencePreviews
      .map((item) => resultsByRefId[item.id])
      .filter((item): item is StudioResponse => Boolean(item?.images?.length))

    if (matchedResponses.length === 0) {
      return null
    }

    const first = matchedResponses[0]
    return {
      ...first,
      images: matchedResponses.flatMap((item) => item.images),
      requestedCount: isGenerating ? batchRequestCount : matchedResponses.length,
    }
  }, [batchRequestCount, displayReferencePreviews, isGenerating, resultsByRefId])
  const [originalImageSize, setOriginalImageSize] = useState<string | null>(null)
  const originalPreviewUrl = displayReferencePreviews[0]?.url ?? null

  useEffect(() => {
    if (!originalPreviewUrl) {
      queueMicrotask(() => setOriginalImageSize(null))
      return
    }
    let cancelled = false
    const img = new window.Image()
    img.onload = () => {
      if (!cancelled && img.naturalWidth > 0 && img.naturalHeight > 0) {
        setOriginalImageSize(`${img.naturalWidth}x${img.naturalHeight}`)
      }
    }
    img.src = originalPreviewUrl
    return () => {
      cancelled = true
    }
  }, [originalPreviewUrl])

  const selectedImage = result?.images[selectedImageIndex] || result?.images[0] || null
  useEffect(() => {
    if (!selectedImage?.src) {
      return
    }
    let cancelled = false
    const img = new window.Image()
    img.onload = () => {
      if (!cancelled && img.naturalWidth > 0 && img.naturalHeight > 0) {
        setActualImageSize(`${img.naturalWidth}x${img.naturalHeight}`)
      }
    }
    img.src = selectedImage.src
    return () => {
      cancelled = true
    }
  }, [selectedImage?.src])

  const hasGeneratedImages = Boolean(result?.images.length)
  const activeHistoryKey = displayReferencePreviews[0]?.id ?? "text-to-image"

  useEffect(() => {
    queueMicrotask(() => setRegionEditorTarget(null))
  }, [activeHistoryKey])
  const layerAdjustments = layerAdjustmentsByRefId[activeHistoryKey] ?? DEFAULT_LAYER_ADJUSTMENTS
  const activeAdjustments =
    adjustLayer === "subject" || adjustLayer === "background"
      ? layerAdjustments[adjustLayer]
      : layerAdjustments.all
  const allCssFilter = buildCssFilter(layerAdjustments.all, "fci-temp-all", "fci-hl-all")
  const subjectCssFilter = buildCssFilter(layerAdjustments.subject, "fci-temp-subject", "fci-hl-subject")
  const backgroundCssFilter = buildCssFilter(layerAdjustments.background, "fci-temp-background", "fci-hl-background")
  const allVignette = layerAdjustments.all.vignette
  const backgroundVignette = layerAdjustments.background.vignette
  const activeHistory = historyByRefId[activeHistoryKey] ?? null
  const effectiveCanvasViewMode: CanvasViewMode =
    canvasViewMode === "original" && displayReferencePreviews.length === 0 && hasGeneratedImages
      ? "result"
      : canvasViewMode === "result" && !hasGeneratedImages && displayReferencePreviews.length > 0
        ? "original"
        : canvasViewMode
  const inputUploadCount = uploads.length
  const maxReferenceUploads = MAX_UPLOADS
  const nextGeneration = (result?.generation ?? 0) + 1
  const continuesFromResult =
    !startFresh && selectedUploads.length <= 1 && Boolean(selectedImage)

  useEffect(() => {
    document.documentElement.lang = getDocumentLang(locale)
    document.title = text.metadataTitle
  }, [locale, text.metadataTitle])

  useEffect(() => {
    if (localeOverride === null) {
      return
    }

    localStorage.setItem(LOCALE_STORAGE_KEY, localeOverride)
    document.cookie = `${LOCALE_COOKIE_KEY}=${encodeURIComponent(localeOverride)}; Path=/; Max-Age=31536000; SameSite=Lax`
  }, [localeOverride])

  useEffect(() => {
    let cancelled = false
    const timeoutId = window.setTimeout(() => {
      void (async () => {
        let preferences = readStoredConnectionPreferences()
        if (isTauriRuntime()) {
          const diskPrefs = await tauriLoadConnectionSettings()
          if (cancelled) return
          if (diskPrefs && diskPrefs.remember && diskPrefs.apiKey) {
            preferences = {
              version: 1,
              remember: true,
              apiKey: diskPrefs.apiKey,
              endpoint: diskPrefs.endpoint.trim() || DEFAULT_ENDPOINT,
            }
          }
        }

        if (cancelled) return
        setRememberKey(preferences.remember)
        setApiKey(preferences.apiKey)
        setEndpoint(preferences.endpoint)

      try {
        const storedOutput = localStorage.getItem(OUTPUT_PREFERENCES_KEY)
        if (storedOutput) {
          const parsed = JSON.parse(storedOutput) as {
            sizeMode?: SizeSelectValue
            customSize?: string
            quality?: string
            outputFormat?: string
            background?: string
            preserveOriginalSubject?: boolean
          }
          if (parsed.sizeMode) setSizeMode(parsed.sizeMode)
          if (parsed.customSize) setCustomSize(parsed.customSize)
          if (parsed.quality) setQuality(parsed.quality)
          if (parsed.outputFormat) setOutputFormat(parsed.outputFormat)
          if (parsed.background) setBackground(parsed.background)
          if (typeof parsed.preserveOriginalSubject === "boolean") {
            setPreserveOriginalSubject(parsed.preserveOriginalSubject)
          }
        }
      } catch {
        // Ignore malformed output preferences.
      }

      try {
        const storedPresets = localStorage.getItem(CUSTOM_PRESETS_KEY)
        if (storedPresets) {
          const parsed = JSON.parse(storedPresets) as { id: string; name: string; prompt: string }[]
          if (Array.isArray(parsed)) {
            setCustomPresets(parsed.filter((item) => item?.id && item?.name && item?.prompt))
          }
        }
      } catch {
        // Ignore malformed custom presets in localStorage.
      }

        setHasLoadedPreferences(true)
      })()
    }, 0)

    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
    }
  }, [])

  useEffect(() => {
    if (!hasLoadedPreferences) {
      return
    }

    if (!rememberKey) {
      clearStoredConnectionPreferences()
      return
    }

    writeStoredConnectionPreferences({ apiKey, endpoint })
  }, [apiKey, endpoint, hasLoadedPreferences, rememberKey])

  useEffect(() => {
    if (!hasLoadedPreferences) {
      return
    }

    try {
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(customPresets))
    } catch {
      // Ignore localStorage quota errors.
    }
  }, [customPresets, hasLoadedPreferences])

  useEffect(() => {
    if (!hasLoadedPreferences) {
      return
    }

    try {
      localStorage.setItem(
        OUTPUT_PREFERENCES_KEY,
        JSON.stringify({
          sizeMode,
          customSize,
          quality,
          outputFormat,
          background,
          preserveOriginalSubject,
        })
      )
    } catch {
      // Ignore localStorage quota errors.
    }
  }, [
    background,
    customSize,
    hasLoadedPreferences,
    outputFormat,
    preserveOriginalSubject,
    quality,
    sizeMode,
  ])

  useEffect(() => {
    if (!isConnectionOpen && openCreativeMenuIndex === null) {
      return
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsConnectionOpen(false)
        setOpenCreativeMenuIndex(null)
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isConnectionOpen, openCreativeMenuIndex])

  useEffect(() => {
    let cancelled = false

    void readCachedStudioResult<{
      historyByRefId?: Record<string, { items: StudioResponse[]; index: number }>
      resultsByRefId?: Record<string, StudioResponse>
      selectedImageIndex?: number
    }>().then((cached) => {
      if (cancelled) {
        return
      }

      const restoredHistory: Record<string, { items: StudioResponse[]; index: number }> =
        cached?.historyByRefId ??
        Object.fromEntries(
          Object.entries(cached?.resultsByRefId ?? {}).map(([key, value]) => [
            key,
            { items: [value], index: 0 },
          ])
        )

      if (Object.keys(restoredHistory).length > 0) {
        setHistoryByRefId((current) =>
          Object.keys(current).length > 0 ? current : restoredHistory
        )
        if (typeof cached?.selectedImageIndex === "number" && cached.selectedImageIndex >= 0) {
          setSelectedImageIndex(cached.selectedImageIndex)
        }
      }

      setHasLoadedResultCache(true)
    })

    void readCachedReferences().then((cached) => {
      if (cancelled) {
        return
      }

      if (cached?.items?.length) {
        const restored = cached.items
          .filter((item) => item?.file instanceof File)
          .map((item) => ({
            file: item.file,
            id: item.id,
            url: URL.createObjectURL(item.file),
          }))

        if (restored.length) {
          setUploads((current) => (current.length > 0 ? current : restored))
          const validIds = new Set(restored.map((item) => item.id))
          const restoredSelected = (cached.selectedIds ?? []).filter((id) => validIds.has(id))
          setSelectedUploadIds((current) => (current.length > 0 ? current : restoredSelected))
          setActiveUploadId((current) => current ?? restoredSelected[0] ?? null)
        }
      }

      setHasLoadedReferencesCache(true)
    })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!hasLoadedReferencesCache) {
      return
    }

    void writeCachedReferences({
      items: uploads.map(({ id, file }) => ({ id, file })),
      selectedIds: selectedUploadIds,
    })
  }, [hasLoadedReferencesCache, selectedUploadIds, uploads])

  useEffect(() => {
    if (!activeHistory) return
    const neighbors = [
      activeHistory.items[activeHistory.index - 1]?.images?.[0],
      activeHistory.items[activeHistory.index + 1]?.images?.[0],
    ]
    for (const img of neighbors) {
      if (!img) continue
      predecodeImageUrl(img.src)
      predecodeImageUrl(img.subjectLayerSrc)
    }
  }, [activeHistory])

  useEffect(() => {
    if (!hasLoadedResultCache) {
      return
    }

    if (Object.keys(historyByRefId).length === 0) {
      clearCastShadowCache()
      void clearCachedStudioResult()
      return
    }

    const timer = window.setTimeout(() => {
      pruneUnusedManagedBlobUrls(historyByRefId)
      void writeCachedStudioResult({ historyByRefId, selectedImageIndex })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [hasLoadedResultCache, historyByRefId, selectedImageIndex])

  useEffect(() => {
    uploadsRef.current = uploads
  }, [uploads])

  useEffect(() => {
    return () => {
      for (const upload of uploadsRef.current) {
        URL.revokeObjectURL(upload.url)
      }

      if (progressResetTimeoutRef.current) {
        window.clearTimeout(progressResetTimeoutRef.current)
      }
    }
  }, [])

  const updatePrompt = useCallback((next: string | ((current: string) => string)) => {
    setCustomPrompt((current) => (typeof next === "function" ? next(current ?? prompt) : next))
  }, [prompt])

  const addUploads = useCallback((files: FileList | File[]) => {
    const accepted: UploadPreview[] = []

    for (const file of Array.from(files)) {
      if (!ACCEPTED_TYPES.has(file.type)) {
        toast.error(t(locale, "unsupportedImageFormat", { name: file.name }))
        continue
      }

      if (file.size > MAX_FILE_SIZE) {
        toast.error(t(locale, "exceedsMaxFileSize", { name: file.name }))
        continue
      }

      accepted.push({
        file,
        id: `${file.name}-${file.lastModified}-${crypto.randomUUID()}`,
        url: URL.createObjectURL(file),
      })
    }

    setUploads((current) => {
      const merged = [...current, ...accepted]
      const { overflow, visible } = splitUploadsByLimit(merged, maxReferenceUploads)

      for (const upload of overflow) {
        URL.revokeObjectURL(upload.url)
      }

      if (overflow.length) {
        toast.warning(t(locale, "maxUploadsWarning", { count: maxReferenceUploads }))
      }

      if (current.length === 0 && visible.length > 0) {
        setSelectedUploadIds([visible[0].id])
        setActiveUploadId(visible[0].id)
      }

      return visible
    })
  }, [locale, maxReferenceUploads])

  const handleReferenceDragEnter = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    event.stopPropagation()

    if (!Array.from(event.dataTransfer.types).includes("Files")) {
      return
    }

    referenceDropDepthRef.current += 1
    event.dataTransfer.dropEffect = "copy"
    setIsReferenceDropActive(true)
  }, [])

  const handleReferenceDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    event.stopPropagation()

    if (Array.from(event.dataTransfer.types).includes("Files")) {
      event.dataTransfer.dropEffect = "copy"
    }
  }, [])

  const handleReferenceDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    event.stopPropagation()

    referenceDropDepthRef.current = Math.max(referenceDropDepthRef.current - 1, 0)

    if (referenceDropDepthRef.current === 0) {
      setIsReferenceDropActive(false)
    }
  }, [])

  const handleReferenceDrop = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    event.stopPropagation()

    referenceDropDepthRef.current = 0
    setIsReferenceDropActive(false)

    if (event.dataTransfer.files.length > 0) {
      addUploads(event.dataTransfer.files)
      return
    }

    const droppedFiles = Array.from(event.dataTransfer.items)
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null)

    if (droppedFiles.length > 0) {
      addUploads(droppedFiles)
    }
  }, [addUploads])

  const addStyleUploads = useCallback((files: FileList | File[]) => {
    const accepted: UploadPreview[] = []
    for (const file of Array.from(files)) {
      if (!ACCEPTED_TYPES.has(file.type)) {
        toast.error(t(locale, "unsupportedImageFormat", { name: file.name }))
        continue
      }
      if (file.size > MAX_FILE_SIZE) {
        toast.error(t(locale, "exceedsMaxFileSize", { name: file.name }))
        continue
      }
      accepted.push({
        file,
        id: `style-${file.name}-${file.lastModified}-${crypto.randomUUID()}`,
        url: URL.createObjectURL(file),
      })
    }
    if (accepted.length) {
      setStyleUploads((current) => {
        const merged = [...current, ...accepted]
        if (merged.length > 2) {
          for (const dropped of merged.slice(2)) {
            URL.revokeObjectURL(dropped.url)
          }
        }
        return merged.slice(0, 2)
      })
    }
  }, [locale])

  const resetCanvasZoom = useCallback(() => {
    setCanvasZoom(1)
    setCanvasPan({ x: 0, y: 0 })
  }, [])

  const updateCanvasZoom = useCallback((nextZoom: number) => {
    const clamped = Math.min(10, Math.max(1, Math.round(nextZoom * 100) / 100))
    setCanvasZoom(clamped)
    if (clamped <= 1) {
      setCanvasPan({ x: 0, y: 0 })
    }
  }, [])

  const removeUpload = useCallback((id: string) => {
    setUploads((current) => {
      const removed = current.find((upload) => upload.id === id)

      if (removed) {
        URL.revokeObjectURL(removed.url)
      }

      return current.filter((upload) => upload.id !== id)
    })
    setSelectedUploadIds((current) => current.filter((item) => item !== id))
    setActiveUploadId((current) => (current === id ? null : current))
    setHistoryByRefId((current) => {
      if (!(id in current)) {
        return current
      }
      const next = { ...current }
      delete next[id]
      return next
    })
  }, [])

  const toggleUploadSelection = useCallback((id: string) => {
    setSelectedUploadIds((current) => {
      const exists = current.includes(id)
      const next = exists ? current.filter((item) => item !== id) : [...current, id]
      setActiveUploadId((active) => {
        if (exists && active === id) {
          return next[0] ?? null
        }
        if (!exists && !active) {
          return id
        }
        return active
      })
      return next
    })
    setStartFresh(false)
  }, [])

  function applyRecipe(recipeId: RemixRecipeId) {
    const recipe = workflow.recipes[recipeId]

    // The next generate continues from the image currently on the canvas.
    setStartFresh(false)
    updatePrompt((current) => appendRemixInstruction(current, recipe.instruction))
    toast.success(workflow.recipeSuccess)
  }

  async function copyPromptToClipboard(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(workflow.copyPromptSuccess)
    } catch {
      toast.error(workflow.copyPromptFailed)
    }
  }

  async function callProxy(
    requestedCount: number,
    targetUploads: UploadPreview[],
    continuesResult: boolean,
    subjectMaskPair?: { imageFile: File; maskFile: File } | null
  ): Promise<{ endpoint: string; images: GeneratedImage[]; usage?: ImageUsage }> {
    const formData = new FormData()
    const expandedPrompt = expandSlashCommands(prompt).prompt
    const basePrompt = buildRequestPrompt(expandedPrompt, continuesResult)
    const preserveGuard =
      preserveOriginalSubject && targetUploads.length > 0
        ? "\n\nCRITICAL: Keep the exact camera angle, zoom, floor/stair perspective, and door/wall positions 100% locked to the input photo—do not zoom out, zoom in, tilt, or shift the ground/steps."
        : ""
    const requestPrompt = `${basePrompt}${preserveGuard}`

    formData.append("apiKey", apiKey.trim())
    formData.append("background", background)
    formData.append("endpoint", endpoint.trim())
    formData.append("imageCount", String(requestedCount))
    formData.append("locale", locale)
    formData.append("model", model)
    formData.append("outputFormat", outputFormat)
    formData.append("prompt", requestPrompt)
    formData.append("quality", quality)
    formData.append("size", size)
    if (preserveOriginalSubject) {
      formData.append("preserveSubject", "true")
    }

    if (subjectMaskPair) {
      formData.append("images", subjectMaskPair.imageFile, subjectMaskPair.imageFile.name)
      formData.append("mask", subjectMaskPair.maskFile, subjectMaskPair.maskFile.name)
    } else {
      for (const upload of targetUploads) {
        const normalized = await compressStyleReferenceFile(upload.file, 1536, 0.92)
        formData.append("images", normalized, normalized.name)
      }
    }
    for (const style of styleUploads) {
      const compactStyle = await compressStyleReferenceFile(style.file, 512)
      formData.append("styleImages", compactStyle, compactStyle.name)
    }

    const reqMeta = `model=${model} | quality=${quality} | size=${size} | endpoint=${endpoint.trim() || "default"} | apiKey=${maskApiKey(apiKey)} | images=${targetUploads.length} | attachments=${styleUploads.length}`
    logAppEvent({
      level: "info",
      source: "Generate",
      message: "Sending /api/images request",
      details: reqMeta,
    })

    if (isTauriRuntime()) {
      const tauriImages: File[] = []
      if (subjectMaskPair) {
        tauriImages.push(subjectMaskPair.imageFile)
      } else {
        for (const upload of targetUploads) {
          tauriImages.push(await compressStyleReferenceFile(upload.file, 1536, 0.92))
        }
      }
      for (const style of styleUploads) {
        tauriImages.push(await compressStyleReferenceFile(style.file, 512))
      }
      const tauriPrompt =
        preserveOriginalSubject && tauriImages.length > 0
          ? "CAMERA & GEOMETRY LOCK: Keep Image 1's exact camera angle, framing, zoom level, horizon line, and structural stair/floor/wall positions aligned (do NOT zoom, crop, tilt, or shift the steps).\n\n" +
            `USER EDIT INSTRUCTION (APPLY VISIBLY TO THE SCENE): ${requestPrompt}\n` +
            "Make sure any requested props, decor, lighting, and atmosphere changes are clearly and tastefully added into the open space without blocking where the subject sits/stands.\n\n" +
            "CLEAN EMPTY PLATE (BACKGROUND ONLY): COMPLETELY REMOVE all people from Image 1 and seamlessly reconstruct the empty wall, stairs, floor, and background behind where they stood. Output an empty scene with ZERO people, ZERO body parts, ZERO clothing/shoes, and ZERO person shadows."
          : requestPrompt
      const tauriRes = await tauriProxyOpenAiImages({
        apiKey: apiKey.trim(),
        endpoint: endpoint.trim(),
        model,
        prompt: tauriPrompt,
        quality,
        size,
        background,
        outputFormat,
        imageCount: requestedCount,
        images: tauriImages,
        mask: subjectMaskPair?.maskFile ?? null,
      })
      if (tauriRes && tauriRes.images.length > 0) {
        return {
          endpoint: tauriRes.endpoint,
          images: tauriRes.images,
          usage: tauriRes.usage as ImageUsage | undefined,
        }
      }
    }

    const response = await fetch("/api/images", {
      method: "POST",
      body: formData,
    })
    const payload = (await response.json().catch(() => ({}))) as {
      endpoint?: string
      error?: string
      images?: GeneratedImage[]
      usage?: ImageUsage
    }

    if (!response.ok) {
      const errMsg =
        payload.error || t(locale, "requestFailedStatus", { status: response.status })
      logAppEvent({
        level: "error",
        source: "API /api/images",
        message: `HTTP ${response.status}: ${errMsg}`,
        details: `${reqMeta}${payload.endpoint ? `\nresolvedEndpoint=${payload.endpoint}` : ""}`,
      })
      throw new Error(errMsg)
    }

    if (!payload.images?.length) {
      const errMsg = t(locale, "noImageInPayload")
      logAppEvent({
        level: "error",
        source: "API /api/images",
        message: errMsg,
        details: reqMeta,
      })
      throw new Error(errMsg)
    }

    logAppEvent({
      level: "info",
      source: "Generate",
      message: `Received ${payload.images.length} image(s)`,
      details: payload.usage
        ? `tokens=${payload.usage.total_tokens ?? "-"} | cost=${formatGenerationCost(payload.usage)}`
        : undefined,
    })

    return {
      endpoint: payload.endpoint || endpoint,
      images: payload.images,
      usage: payload.usage,
    }
  }

  async function buildBatchTargets(): Promise<{
    continuesResult: boolean
    targets: { refKey: string; uploads: UploadPreview[]; continuesResult: boolean }[]
  }> {
    if (selectedUploads.length > 1) {
      const batchPool = skipGeneratedInBatch
        ? selectedUploads.filter((upload) => !resultsByRefId[upload.id]?.images?.length)
        : selectedUploads
      if (batchPool.length === 0) {
        throw new Error(
          "All selected photos already have results. Uncheck 'Skip already generated' to regenerate."
        )
      }
      const targets = await Promise.all(
        batchPool.map(async (upload) => {
          const existingRes = resultsByRefId[upload.id]
          const existingImg = existingRes?.images?.[0]
          if (!startFresh && existingImg) {
            const continuationSource =
              preserveOriginalSubject && existingImg.backgroundLayerSrc
                ? { ...existingImg, src: existingImg.backgroundLayerSrc }
                : existingImg
            const continuationUpload = await createGeneratedUploadPreview({
              image: continuationSource,
              index: 0,
              locale,
              outputFormat: existingRes.outputFormat || outputFormat,
            })
            return {
              refKey: upload.id,
              uploads: [continuationUpload],
              continuesResult: true,
            }
          }
          return {
            refKey: upload.id,
            uploads: [upload],
            continuesResult: false,
          }
        })
      )
      return {
        continuesResult: targets.some((t) => t.continuesResult),
        targets,
      }
    }

    if (!startFresh && selectedImage) {
      const continuationSource =
        preserveOriginalSubject && selectedImage.backgroundLayerSrc
          ? { ...selectedImage, src: selectedImage.backgroundLayerSrc }
          : selectedImage
      const continuationUpload = await createGeneratedUploadPreview({
        image: continuationSource,
        index: selectedImageIndex,
        locale,
        outputFormat: result?.outputFormat || outputFormat,
      })

      return {
        continuesResult: true,
        targets: [
          {
            refKey: activeHistoryKey,
            uploads: [continuationUpload],
            continuesResult: true,
          },
        ],
      }
    }

    if (selectedUploads.length === 1) {
      const upload = selectedUploads[0]
      return {
        continuesResult: false,
        targets: [
          {
            refKey: upload.id,
            uploads: [upload],
            continuesResult: false,
          },
        ],
      }
    }

    if (activePreviewUpload) {
      return {
        continuesResult: false,
        targets: [
          {
            refKey: activePreviewUpload.id,
            uploads: [activePreviewUpload],
            continuesResult: false,
          },
        ],
      }
    }

    return {
      continuesResult: false,
      targets: [
        {
          refKey: "text-to-image",
          uploads: [],
          continuesResult: false,
        },
      ],
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (croppingOnly) {
      await handleCropOnly()
      return
    }

    if (progressResetTimeoutRef.current) {
      window.clearTimeout(progressResetTimeoutRef.current)
      progressResetTimeoutRef.current = null
    }

    if (!prompt.trim()) {
      toast.error(text.promptRequired)
      return
    }

    if (isCustomSize && !customSizeValue) {
      toast.error(text.customAspectInvalid)
      return
    }

    let batch: Awaited<ReturnType<typeof buildBatchTargets>>

    try {
      batch = await buildBatchTargets()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : workflow.stageFailed)
      return
    }

    const { continuesResult, targets } = batch

    if (targets.length === 0) {
      toast.error(workflow.selectPhotoRequired)
      return
    }

    setIsGenerating(true)
    setProgress(8)
    setSelectedImageIndex(0)
    resetCanvasZoom()
    setCanvasViewMode((current) => (current === "compare" ? "compare" : "result"))

    const total = targets.length
    stopRequestedRef.current = false
    setIsStopping(false)
    const continuationUrls = continuesResult
      ? targets.flatMap((t) => (t.uploads[0]?.url ? [t.uploads[0].url] : []))
      : []
    let completedCount = 0
    let firstError: unknown = null
    let activeSliceCap = total > 1 ? Math.round((1 / total) * 55) + 5 : 55
    const statusToastId = "studio-generation-status"
    const updateStatus = (message: string, nextPct?: number) => {
      toast.loading(message, { id: statusToastId })
      setGenerationStatus(message)
      if (typeof nextPct === "number") {
        setProgress((current) => Math.max(current, nextPct))
      }
    }

    const formatStepLabel = (idx: number, label: string) =>
      total > 1 ? `(${idx + 1}/${total}) ${label}` : label

    updateStatus(formatStepLabel(0, "Generating AI image..."), 5)

    const progressTimer = window.setInterval(() => {
      setProgress((current) => {
        if (current >= activeSliceCap) {
          return current
        }
        return Math.min(activeSliceCap, current + 2)
      })
    }, 650)

    try {
      const runTarget = async (
        target: {
          refKey: string
          uploads: UploadPreview[]
          continuesResult: boolean
        },
        targetIndex: number
      ) => {
        const sliceStart = 5 + Math.round((targetIndex / total) * 90)
        const sliceSpan = Math.max(1, Math.round(((targetIndex + 1) / total) * 90) + 5 - sliceStart)
        const stepPct = (fraction: number) => Math.min(95, sliceStart + Math.round(sliceSpan * fraction))
        activeSliceCap = stepPct(0.55)
        updateStatus(formatStepLabel(targetIndex, "Generating AI image..."), stepPct(0.05))

        try {
          const subjectFile = target.continuesResult
            ? (uploads.find((u) => u.id === target.refKey)?.file ??
              activePreviewUpload?.file ??
              selectedUploads[0]?.file ??
              target.uploads[0]?.file)
            : target.uploads[0]?.file

          updateStatus(formatStepLabel(targetIndex, "Generating AI image..."), stepPct(0.2))
          const topUp = await callProxy(1, target.uploads, target.continuesResult)
          const singleResponse: StudioResponse = {
            endpoint: topUp.endpoint,
            generation: nextGeneration,
            images: topUp.images.slice(0, 1),
            model,
            outputFormat,
            prompt: prompt.trim(),
            quality,
            requestedCount: 1,
            size,
            usage: topUp.usage,
          }

          let resolvedRefKey = target.refKey

          if (preserveOriginalSubject && subjectFile && singleResponse.images[0]) {
            try {
              let backgroundLayerSrc = singleResponse.images[0].src
              if (aiEnhanceBackground) {
                const [subjectBitmap, bgBitmap] = await Promise.all([
                  createImageBitmap(subjectFile),
                  fetch(backgroundLayerSrc)
                    .then((r) => r.blob())
                    .then((b) => createImageBitmap(b)),
                ])
                let targetScale: 2 | 4 | null = null
                try {
                  const origLong = Math.max(subjectBitmap.width, subjectBitmap.height)
                  const bgLong = Math.max(bgBitmap.width, bgBitmap.height)
                  const ratio = bgLong > 0 ? origLong / bgLong : 1
                  if (bgLong < 3200 && ratio > 1.15) {
                    targetScale = ratio >= 2.6 ? 4 : 2
                  }
                } finally {
                  subjectBitmap.close()
                  bgBitmap.close()
                }
                if (targetScale) {
                  activeSliceCap = stepPct(0.72)
                  updateStatus(
                    formatStepLabel(targetIndex, "Enhancing background..."),
                    stepPct(0.62)
                  )
                  const upResult = await upscaleWithBlankGuard(backgroundLayerSrc, targetScale)
                  if (upResult.dataUrl) {
                    backgroundLayerSrc = upResult.dataUrl
                  } else if (upResult.error) {
                    logAppEvent({ level: "warn", source: "AI Enhance", message: upResult.error })
                    toast.warning(upResult.error)
                  }
                }
              }
              activeSliceCap = stepPct(0.86)
              updateStatus(
                formatStepLabel(targetIndex, "Cropping original subject..."),
                stepPct(0.76)
              )
              const previousSubjectLayerSrc = target.continuesResult
                ? (resultsByRefId[target.refKey]?.images?.[0]?.subjectLayerSrc ??
                  selectedImage?.subjectLayerSrc)
                : undefined
              const rawSubjectLayerSrc =
                previousSubjectLayerSrc ?? (await cutoutOriginalSubjectDataUrl(subjectFile))
              activeSliceCap = stepPct(0.96)
              updateStatus(
                formatStepLabel(targetIndex, "Matching subject color..."),
                stepPct(0.88)
              )
              const originalShadowRefSrc = URL.createObjectURL(subjectFile)
              try {
                const {
                  subjectLayerSrc,
                  backgroundLayerSrc: compactBgSrc,
                  subjectFit,
                } = await harmonizeSubjectWithBackground(
                  rawSubjectLayerSrc,
                  backgroundLayerSrc,
                  0.55,
                  { cleanPlate: true, originalSrc: originalShadowRefSrc }
                )
                updateStatus(
                  formatStepLabel(targetIndex, "Generating contact & cast shadow..."),
                  stepPct(0.94)
                )
                const { shadowLayerSrc, shadowSettings } = await generateSubjectShadowLayer(
                  subjectLayerSrc,
                  compactBgSrc,
                  undefined,
                  originalShadowRefSrc
                )
                const compositedSrc = await compositeLayeredResult({
                  backgroundSrc: compactBgSrc,
                  subjectSrc: subjectLayerSrc,
                  shadowSrc: shadowLayerSrc,
                  shadowOpacity: shadowSettings.opacity,
                  shadowEnabled: shadowSettings.enabled,
                })
                singleResponse.images[0] = {
                  ...singleResponse.images[0],
                  src: compositedSrc,
                  backgroundLayerSrc: compactBgSrc,
                  subjectLayerSrc,
                  rawSubjectLayerSrc,
                  shadowLayerSrc,
                  shadowSettings,
                  shadowOriginalSrc: shadowLayerSrc,
                  subjectFit,
                  isDraft: false,
                  draftReason: undefined,
                }
              } finally {
                URL.revokeObjectURL(originalShadowRefSrc)
              }
            } catch (compositeError) {
              const compositeMsg =
                compositeError instanceof Error
                  ? compositeError.message
                  : "Subject composite failed."
              logAppEvent({
                level: "error",
                source: "Subject Composite",
                message: compositeMsg,
              })
              singleResponse.images[0] = {
                ...singleResponse.images[0],
                backgroundLayerSrc: singleResponse.images[0].src,
                isDraft: true,
                draftReason: compositeMsg,
              }
              toast.error(`Saved as Draft — ${compositeMsg}`)
            }
          } else if (aiEnhanceBackground && singleResponse.images[0]) {
            try {
              const bgBitmap = await fetch(singleResponse.images[0].src)
                .then((r) => r.blob())
                .then((b) => createImageBitmap(b))
              const bgLong = Math.max(bgBitmap.width, bgBitmap.height)
              bgBitmap.close()
              if (bgLong < 3200) {
                activeSliceCap = stepPct(0.85)
                updateStatus(
                  formatStepLabel(targetIndex, "Enhancing AI image..."),
                  stepPct(0.72)
                )
                const upResult = await upscaleWithBlankGuard(singleResponse.images[0].src, 2)
                if (upResult.dataUrl) {
                  singleResponse.images[0] = {
                    ...singleResponse.images[0],
                    src: upResult.dataUrl,
                  }
                } else if (upResult.error) {
                  logAppEvent({ level: "warn", source: "AI Enhance", message: upResult.error })
                  toast.warning(upResult.error)
                }
              }
            } catch (enhanceError) {
              toast.warning(
                enhanceError instanceof Error ? enhanceError.message : "AI enhance skipped."
              )
            }
          }

          if (target.refKey === "text-to-image" && !continuesResult && singleResponse.images[0]) {
            const generatedUpload = await createGeneratedUploadPreview({
              image: singleResponse.images[0],
              index: uploads.length,
              locale,
              outputFormat,
            })
            resolvedRefKey = generatedUpload.id
            setUploads((current) => {
              const merged = [...current, generatedUpload]
              if (merged.length > MAX_UPLOADS) {
                for (const dropped of merged.slice(0, merged.length - MAX_UPLOADS)) {
                  URL.revokeObjectURL(dropped.url)
                }
              }
              return merged.slice(-MAX_UPLOADS)
            })
            setSelectedUploadIds([generatedUpload.id])
            setActiveUploadId(generatedUpload.id)
          }

          const compactedResponse = await compactDataUrlsToBlobUrls(singleResponse)
          completedCount += 1
          setHistoryByRefId((current) => {
            const entry = current[resolvedRefKey]
            const kept = entry ? entry.items.slice(0, entry.index + 1) : []
            const items = [...kept, compactedResponse].slice(-12)
            return { ...current, [resolvedRefKey]: { items, index: items.length - 1 } }
          })
          setProgress(stepPct(1))
        } catch (error) {
          if (!firstError) {
            firstError = error
          }
        }
      }

      for (let idx = 0; idx < targets.length; idx += 1) {
        if (stopRequestedRef.current) break
        await runTarget(targets[idx], idx)
        if (stopRequestedRef.current) break
        if (idx + 1 < targets.length) {
          await new Promise<void>((resolve) => setTimeout(resolve, 80))
        }
      }

      if (stopRequestedRef.current) {
        if (completedCount > 0) {
          toast.info(`Stopped (${completedCount}/${total} generated kept)`)
          setStartFresh(false)
        } else {
          toast.info("Generation stopped")
        }
        setProgress(0)
        setGenerationStatus("")
        return
      }

      if (completedCount === 0) {
        throw firstError instanceof Error
          ? firstError
          : new Error(text.allRequestsFailed)
      }

      setProgress(100)

      if (completedCount < total && firstError) {
        const partialMsg = t(locale, "generatedPartialWarning", {
          count: completedCount,
          total,
          error: getGenerationErrorMessage(firstError, String(firstError)),
        })
        logAppEvent({ level: "warn", source: "Batch", message: partialMsg })
        toast.warning(partialMsg, { duration: 8000 })
      } else {
        toast.success(
          t(locale, "generatedSuccess", {
            count: completedCount,
            suffix: pluralSuffix(locale, completedCount),
          })
        )
      }

      // After a run the canvas keeps evolving: the next generate continues the
      // newest version instead of restarting from the raw photo.
      setStartFresh(false)

      setGenerationStatus("Done")
      progressResetTimeoutRef.current = window.setTimeout(() => {
        setProgress(0)
        setGenerationStatus("")
        progressResetTimeoutRef.current = null
      }, 900)
    } catch (error) {
      const errMsg = getGenerationErrorMessage(error, text.generationFailed)
      logAppEvent({ level: "error", source: "Generate", message: errMsg })
      toast.dismiss(statusToastId)
      toast.error(errMsg, { duration: 8000 })
      setProgress(0)
      setGenerationStatus("")
    } finally {
      stopRequestedRef.current = false
      setIsStopping(false)
      toast.dismiss(statusToastId)
      window.clearInterval(progressTimer)
      setIsGenerating(false)

      for (const url of continuationUrls) {
        URL.revokeObjectURL(url)
      }
    }
  }

  async function handleCropOnly() {
    if (isGenerating || isCroppingOnly) return
    const pool =
      selectedUploads.length > 1
        ? skipGeneratedInBatch
          ? selectedUploads.filter((u) => !resultsByRefId[u.id]?.images?.length)
          : selectedUploads
        : activePreviewUpload
          ? [activePreviewUpload]
          : selectedUploads.slice(0, 1)

    if (pool.length === 0) {
      toast.error("Pilih minimal 1 foto terlebih dahulu.")
      return
    }

    setIsCroppingOnly(true)
    stopRequestedRef.current = false
    setIsStopping(false)
    setProgress(8)
    setGenerationStatus(
      pool.length > 1 ? `Cropping 1/${pool.length}...` : "Cropping subject..."
    )
    const statusToastId = toast.loading(
      pool.length > 1 ? `Cropping ${pool.length} photos...` : "Cropping subject..."
    )

    let doneCount = 0
    try {
      for (let i = 0; i < pool.length; i += 1) {
        if (stopRequestedRef.current) break
        const upload = pool[i]
        const label = pool.length > 1 ? `[${i + 1}/${pool.length}] Cropping subject...` : "Cropping subject..."
        setGenerationStatus(label)
        setProgress(Math.min(92, Math.round(((i + 0.3) / pool.length) * 100)))
        toast.loading(label, { id: statusToastId })

        const cutoutSrc = await cutoutOriginalSubjectDataUrl(upload.file)
        let dimStr = originalImageSize || "auto"
        try {
          const bmp = await createImageBitmap(upload.file, { imageOrientation: "from-image" })
          dimStr = `${bmp.width}x${bmp.height}`
          bmp.close()
        } catch {
          // keep fallback size
        }

        const prevEntry = historyByRefId[upload.id]
        const prevGen = prevEntry?.items[prevEntry.index]?.generation ?? 0
        const cutoutResponse: StudioResponse = {
          endpoint: "",
          generation: prevGen + 1,
          images: [
            {
              src: cutoutSrc,
              subjectLayerSrc: cutoutSrc,
            },
          ],
          model: "ben2-cutout",
          outputFormat: "png",
          prompt: "",
          quality: "high",
          requestedCount: 1,
          size: dimStr,
        }

        const compactedCutout = await compactDataUrlsToBlobUrls(cutoutResponse)
        setHistoryByRefId((current) => {
          const entry = current[upload.id]
          const kept = entry ? entry.items.slice(0, entry.index + 1) : []
          const items = [...kept, compactedCutout].slice(-12)
          return { ...current, [upload.id]: { items, index: items.length - 1 } }
        })
        doneCount += 1
        setProgress(Math.round(((i + 1) / pool.length) * 100))
      }

      if (stopRequestedRef.current) {
        toast.dismiss(statusToastId)
        toast.info(
          doneCount > 0 ? `Stopped (${doneCount}/${pool.length} cropped kept)` : "Cropping stopped"
        )
        setProgress(0)
        setGenerationStatus("")
        return
      }

      logAppEvent({
        level: "info",
        source: "Crop Only",
        message: `Cropped ${doneCount} photo(s) locally (Rp 0)`,
      })
      toast.dismiss(statusToastId)
      toast.success(
        doneCount > 1
          ? `Cropped ${doneCount} photos (transparent PNG ready)`
          : "Subject cropped (transparent PNG ready)"
      )
      setGenerationStatus("Done")
      progressResetTimeoutRef.current = window.setTimeout(() => {
        setProgress(0)
        setGenerationStatus("")
        progressResetTimeoutRef.current = null
      }, 900)
    } catch (error) {
      const errMsg = getGenerationErrorMessage(error, "Failed to crop subject.")
      logAppEvent({ level: "error", source: "Crop Only", message: errMsg })
      toast.dismiss(statusToastId)
      toast.error(errMsg, { duration: 8000 })
      setProgress(0)
      setGenerationStatus("")
    } finally {
      stopRequestedRef.current = false
      setIsStopping(false)
      toast.dismiss(statusToastId)
      setIsCroppingOnly(false)
    }
  }

  function handleStopGeneration() {
    stopRequestedRef.current = true
    setIsStopping(true)
  }

  async function handleSelectAdjustLayer(
    layer: "all" | "original" | "subject" | "shadow" | "background" | `extra:${string}`
  ) {
    if (isInlineEraserActive) {
      const nextExtraId = layer.startsWith("extra:") ? layer.slice("extra:".length) : null
      if (
        layer === "all" ||
        layer === "background" ||
        layer === "original" ||
        nextExtraId !== eraserTargetExtraId
      ) {
        if (inlineEraser.hasUnsavedChanges()) {
          toast.info("Klik Apply atau Cancel dulu sebelum pindah ke layer lain.")
          return
        }
        setIsSubjectEraserOpen(false)
        setEraserTargetExtraId(null)
      } else if (layer === "shadow" || layer === "subject") {
        inlineEraser.setEditTarget(layer)
      }
    }
    if (layer === "original") {
      setShowOriginalUnderlay((v) => !v)
      return
    }
    if (
      layer === "all" ||
      layer === "shadow" ||
      layer.startsWith("extra:") ||
      result?.model === "ben2-cutout" ||
      (selectedImage?.backgroundLayerSrc && selectedImage?.subjectLayerSrc)
    ) {
      setAdjustLayer(layer)
      return
    }
    const subjectFile = activePreviewUpload?.file ?? selectedUploads[0]?.file
    if (!selectedImage || !subjectFile || isPreparingLayers) {
      return
    }
    setIsPreparingLayers(true)
    const toastId = toast.loading("Preparing Subject & Background layers...")
    try {
      const subjectLayerSrc = await cutoutOriginalSubjectDataUrl(subjectFile)
      const backgroundLayerSrc = selectedImage.src
      setHistoryByRefId((current) => {
        const entry = current[activeHistoryKey]
        if (!entry) return current
        const activeResp = entry.items[entry.index]
        if (!activeResp) return current
        const nextImages = activeResp.images.map((img, idx) =>
          idx === selectedImageIndex
            ? { ...img, backgroundLayerSrc, subjectLayerSrc }
            : img
        )
        const nextItems = entry.items.map((item, idx) =>
          idx === entry.index ? { ...item, images: nextImages } : item
        )
        return { ...current, [activeHistoryKey]: { ...entry, items: nextItems } }
      })
      setAdjustLayer(layer)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to prepare layers."
      )
    } finally {
      toast.dismiss(toastId)
      setIsPreparingLayers(false)
    }
  }

  function updateSelectedImageLayersState(
    updater: (img: StudioResponse["images"][number]) => Partial<StudioResponse["images"][number]>,
    target?: { historyKey: string; imageIndex: number }
  ) {
    const historyKey = target?.historyKey ?? activeHistoryKey
    const imageIndex = target?.imageIndex ?? selectedImageIndex
    if (!target && (!selectedImage || !result)) return
    setHistoryByRefId((current) => {
      const entry = current[historyKey]
      if (!entry) return current
      const active = entry.items[entry.index]
      if (!active || !active.images[imageIndex]) return current
      const nextImages = active.images.map((img, idx) =>
        idx === imageIndex ? { ...img, ...updater(img) } : img
      )
      const nextItem: StudioResponse = {
        ...active,
        images: nextImages,
      }
      const kept = entry.items.slice(0, entry.index + 1)
      const items = [...kept, nextItem].slice(-12)
      return {
        ...current,
        [historyKey]: { items, index: items.length - 1 },
      }
    })
  }

  function updateSelectedImageExtraLayers(
    updater: (layers: ExtraImageLayer[]) => ExtraImageLayer[]
  ) {
    updateSelectedImageLayersState((img) => ({
      extraLayers: updater(img.extraLayers ?? []),
    }))
  }

  function insertLayerIdInOrder(
    img: StudioResponse["images"][number],
    newLayerId: string,
    anchorLayerId?: string
  ): string[] {
    const order = resolveLayerOrder(
      Boolean(img.shadowLayerSrc),
      img.extraLayers ?? [],
      img.layerOrder
    )
    const idx = anchorLayerId ? order.indexOf(anchorLayerId) : -1
    if (idx >= 0) {
      const next = [...order]
      next.splice(idx, 0, newLayerId)
      return next
    }
    return [newLayerId, ...order]
  }

  function handleReorderLayers(fromId: string, toId: string) {
    if (!selectedImage || fromId === toId) return
    updateSelectedImageLayersState((img) => {
      const order = resolveLayerOrder(
        Boolean(img.shadowLayerSrc),
        img.extraLayers ?? [],
        img.layerOrder
      )
      const fromIdx = order.indexOf(fromId)
      const toIdx = order.indexOf(toId)
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return {}
      const next = [...order]
      const [moved] = next.splice(fromIdx, 1)
      next.splice(toIdx, 0, moved)
      return { layerOrder: next }
    })
  }

  async function handleAddExtraLayer(file: File) {
    if (!selectedImage) return
    try {
      const src = await blobToDataUrl(file)
      const id = createExtraLayerId(selectedImage.extraLayers)
      const baseName = file.name.replace(/\.[^.]+$/, "").slice(0, 22) || "Layer"
      const newLayer: ExtraImageLayer = {
        id,
        name: baseName,
        src,
        visible: true,
        opacity: 100,
        blendMode: "normal",
        placement: "above-subject",
        offsetX: 0,
        offsetY: 0,
        scale: 100,
      }
      updateSelectedImageLayersState((img) => {
        const nextExtras = [...(img.extraLayers ?? []), newLayer]
        return {
          extraLayers: nextExtras,
          layerOrder: insertLayerIdInOrder(
            { ...img, extraLayers: nextExtras },
            `extra:${id}`,
            adjustLayer === "all" ? undefined : adjustLayer
          ),
        }
      })
      setAdjustLayer(`extra:${id}`)
      toast.success(`Added layer "${baseName}"`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to add layer.")
    }
  }

  function handleDuplicateActiveLayer() {
    if (!selectedImage) return
    const id = createExtraLayerId(selectedImage.extraLayers)
    let newLayer: ExtraImageLayer | null = null

    if (adjustLayer.startsWith("extra:")) {
      const sourceId = adjustLayer.slice(6)
      const source = (selectedImage.extraLayers ?? []).find((l) => l.id === sourceId)
      if (source) {
        newLayer = { ...source, id, name: `${source.name} Copy` }
      }
    } else if (adjustLayer === "shadow" && activeShadowPreviewSrc) {
      newLayer = {
        id,
        name: "Shadow Copy",
        src: activeShadowPreviewSrc,
        visible: true,
        opacity: activeShadowSettings.opacity,
        blendMode: "multiply",
        placement: "below-subject",
        offsetX: activeShadowSettings.offsetX ?? 0,
        offsetY: activeShadowSettings.offsetY ?? 0,
        scale: 100,
        kind: "shadow",
        shadowSettings: { ...activeShadowSettings },
        shadowEditedManually: selectedImage.shadowEditedManually,
        shadowUnblurredSrc: selectedImage.shadowUnblurredSrc ?? activeShadowPreviewSrc,
        shadowOriginalSrc: selectedImage.shadowOriginalSrc ?? activeShadowPreviewSrc,
      }
    } else if (adjustLayer === "background" && selectedImage.backgroundLayerSrc) {
      newLayer = {
        id,
        name: "Background Copy",
        src: selectedImage.backgroundLayerSrc,
        visible: true,
        opacity: 100,
        blendMode: "normal",
        placement: "below-subject",
        offsetX: 0,
        offsetY: 0,
        scale: 100,
        kind: "background",
      }
    } else if (selectedImage.subjectLayerSrc) {
      newLayer = {
        id,
        name: "Subject Copy",
        src: selectedImage.subjectLayerSrc,
        visible: true,
        opacity: 100,
        blendMode: "normal",
        placement: "above-subject",
        offsetX: activeSubjectOffset.x,
        offsetY: activeSubjectOffset.y,
        scale: 100,
        kind: "subject",
      }
    }

    if (!newLayer) return
    updateSelectedImageLayersState((img) => {
      const nextExtras = [...(img.extraLayers ?? []), newLayer]
      return {
        extraLayers: nextExtras,
        layerOrder: insertLayerIdInOrder(
          { ...img, extraLayers: nextExtras },
          `extra:${id}`,
          adjustLayer === "all" ? undefined : adjustLayer
        ),
      }
    })
    setAdjustLayer(`extra:${id}`)
  }

  function handleUpdateExtraLayer(
    layerId: string,
    patch: Partial<ExtraImageLayer>,
    commit = false
  ) {
    const baseLayers = selectedImage?.extraLayers ?? []
    const currentLayer =
      liveExtraLayer &&
      liveExtraLayer.historyKey === activeHistoryKey &&
      liveExtraLayer.layer.id === layerId
        ? liveExtraLayer.layer
        : baseLayers.find((l) => l.id === layerId)
    if (!currentLayer) return
    const nextLayer: ExtraImageLayer = { ...currentLayer, ...patch }
    const dx = (nextLayer.offsetX ?? 0) - (currentLayer.offsetX ?? 0)
    const dy = (nextLayer.offsetY ?? 0) - (currentLayer.offsetY ?? 0)
    const scaleChanged = patch.scale !== undefined
    const moveChanged = Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6
    const linkedBase =
      liveExtraLayer &&
      liveExtraLayer.historyKey === activeHistoryKey &&
      liveExtraLayer.linkedLayer?.linkedToLayerId === layerId
        ? liveExtraLayer.linkedLayer
        : baseLayers.find((l) => l.linkedToLayerId === layerId)
    const rawLinkedX = (linkedBase?.offsetX ?? 0) + (moveChanged ? dx : 0)
    const rawLinkedY = (linkedBase?.offsetY ?? 0) + (moveChanged ? dy : 0)
    const linkedX = commit ? Math.round(rawLinkedX * 10) / 10 : rawLinkedX
    const linkedY = commit ? Math.round(rawLinkedY * 10) / 10 : rawLinkedY
    const nextLinked: ExtraImageLayer | undefined = linkedBase
      ? {
          ...linkedBase,
          offsetX: linkedX,
          offsetY: linkedY,
          scale: scaleChanged ? (nextLayer.scale ?? 100) : linkedBase.scale,
          shadowSettings: linkedBase.shadowSettings
            ? {
                ...linkedBase.shadowSettings,
                offsetX: linkedX,
                offsetY: linkedY,
              }
            : linkedBase.shadowSettings,
        }
      : undefined
    if (!commit) {
      setLiveExtraLayer({
        historyKey: activeHistoryKey,
        layer: nextLayer,
        linkedLayer: nextLinked,
      })
      return
    }
    setLiveExtraLayer(null)
    updateSelectedImageExtraLayers((layers) =>
      layers.map((l) => {
        if (l.id === layerId) return nextLayer
        if (nextLinked && l.id === nextLinked.id) return nextLinked
        return l
      })
    )
  }

  const extraShadowLiveBusyRef = useRef(false)
  const extraShadowLivePendingRef = useRef<{
    layerId: string
    historyKey: string
    nextSettings: ShadowSettings
    subjectSrc?: string
    bgSrc?: string
    shadowEditedManually?: boolean
    baseSrc: string
    origSettings: ShadowSettings
  } | null>(null)

  async function runLiveExtraShadow(
    first: NonNullable<typeof extraShadowLivePendingRef.current>
  ) {
    if (extraShadowLiveBusyRef.current) {
      extraShadowLivePendingRef.current = first
      return
    }
    extraShadowLiveBusyRef.current = true
    try {
      let job: typeof extraShadowLivePendingRef.current = first
      while (job) {
        let nextSrc: string | null = null
        if (job.shadowEditedManually) {
          nextSrc = await renderBlurredShadowDataUrl(
            job.baseSrc,
            job.nextSettings.blur,
            "preview",
            {
              skewDeg: (job.nextSettings.directionDeg ?? 0) - (job.origSettings.directionDeg ?? 0),
              scaleX:
                (job.nextSettings.widthPct ?? 100) / Math.max(1, job.origSettings.widthPct ?? 100),
              scaleY:
                (job.nextSettings.depth ?? 0.36) / Math.max(0.05, job.origSettings.depth ?? 0.36),
            }
          ).catch(() => null)
        } else if (job.subjectSrc) {
          if (hasCastShadowCache(job.subjectSrc)) {
            nextSrc = await renderCastShadowFast(job.subjectSrc, job.nextSettings, "preview").catch(
              () => null
            )
          } else if (job.bgSrc) {
            const res = await generateSubjectShadowLayer(job.subjectSrc, job.bgSrc, {
              ...job.nextSettings,
              autoFit: false,
            }).catch(() => null)
            nextSrc = res?.shadowLayerSrc ?? null
          }
        }
        if (nextSrc) {
          const done = job
          setLiveExtraLayer((prev) =>
            prev &&
            prev.historyKey === done.historyKey &&
            prev.layer.id === done.layerId
              ? { ...prev, layer: { ...prev.layer, src: nextSrc } }
              : prev
          )
        }
        job = extraShadowLivePendingRef.current
        extraShadowLivePendingRef.current = null
      }
    } finally {
      extraShadowLiveBusyRef.current = false
    }
  }

  async function handleUpdateExtraShadowLayer(
    layerId: string,
    patch: Partial<ShadowSettings>,
    commit = false
  ) {
    const baseLayers = selectedImage?.extraLayers ?? []
    const currentLayer =
      liveExtraLayer &&
      liveExtraLayer.historyKey === activeHistoryKey &&
      liveExtraLayer.layer.id === layerId
        ? liveExtraLayer.layer
        : baseLayers.find((l) => l.id === layerId)
    if (!currentLayer) return
    const baseSettings = currentLayer.shadowSettings ?? {
      ...DEFAULT_SHADOW_SETTINGS,
      opacity: currentLayer.opacity,
      offsetX: currentLayer.offsetX,
      offsetY: currentLayer.offsetY,
    }
    const nextSettings: ShadowSettings = { ...baseSettings, ...patch }
    const geomChanged =
      patch.directionDeg !== undefined ||
      patch.wallReach !== undefined ||
      patch.depth !== undefined ||
      patch.widthPct !== undefined ||
      patch.blur !== undefined
    const subjectSrc = currentLayer.shadowSourceSrc ?? selectedImage?.subjectLayerSrc
    const bgSrc = selectedImage?.backgroundLayerSrc ?? selectedImage?.src

    const immediateLayer: ExtraImageLayer = {
      ...currentLayer,
      opacity: nextSettings.opacity,
      offsetX: nextSettings.offsetX ?? 0,
      offsetY: nextSettings.offsetY ?? 0,
      shadowSettings: nextSettings,
    }
    if (!commit) {
      setLiveExtraLayer({ historyKey: activeHistoryKey, layer: immediateLayer })
      if (geomChanged) {
        void runLiveExtraShadow({
          layerId,
          historyKey: activeHistoryKey,
          nextSettings,
          subjectSrc,
          bgSrc,
          shadowEditedManually: currentLayer.shadowEditedManually,
          baseSrc: currentLayer.shadowUnblurredSrc ?? currentLayer.src,
          origSettings: selectedImage?.shadowSettings ?? DEFAULT_SHADOW_SETTINGS,
        })
      }
      return
    }

    let nextSrc = currentLayer.src
    if (geomChanged) {
      if (currentLayer.shadowEditedManually) {
        const baseSrc = currentLayer.shadowUnblurredSrc ?? currentLayer.src
        const origSettings = selectedImage?.shadowSettings ?? DEFAULT_SHADOW_SETTINGS
        const rendered = await renderBlurredShadowDataUrl(baseSrc, nextSettings.blur, "full", {
          skewDeg: (nextSettings.directionDeg ?? 0) - (origSettings.directionDeg ?? 0),
          scaleX: (nextSettings.widthPct ?? 100) / Math.max(1, origSettings.widthPct ?? 100),
          scaleY: (nextSettings.depth ?? 0.36) / Math.max(0.05, origSettings.depth ?? 0.36),
        })
        if (rendered) nextSrc = rendered
      } else if (subjectSrc) {
        if (hasCastShadowCache(subjectSrc)) {
          const rendered = await renderCastShadowFast(subjectSrc, nextSettings, "full")
          if (rendered) nextSrc = rendered
        } else if (bgSrc) {
          const res = await generateSubjectShadowLayer(subjectSrc, bgSrc, {
            ...nextSettings,
            autoFit: false,
          }).catch(() => null)
          if (res?.shadowLayerSrc) nextSrc = res.shadowLayerSrc
        }
      }
    }

    const nextLayer: ExtraImageLayer = {
      ...immediateLayer,
      src: nextSrc,
    }
    setLiveExtraLayer(null)
    updateSelectedImageExtraLayers((layers) =>
      layers.map((l) => (l.id === layerId ? nextLayer : l))
    )
  }

  async function handleAutoMatchExtraShadowLayer(layerId: string) {
    const currentLayer = (selectedImage?.extraLayers ?? []).find((l) => l.id === layerId)
    const subjectSrc = currentLayer?.shadowSourceSrc ?? selectedImage?.subjectLayerSrc
    const bgSrc = selectedImage?.backgroundLayerSrc ?? selectedImage?.src
    if (!bgSrc || !subjectSrc || !currentLayer || isUpdatingShadow) {
      return
    }
    setIsUpdatingShadow(true)
    try {
      const subjectFile =
        !currentLayer.shadowSourceSrc
          ? (uploads.find((u) => u.id === activeHistoryKey)?.file ??
            activePreviewUpload?.file ??
            selectedUploads[0]?.file)
          : undefined
      const origRefSrc = subjectFile ? await blobToDataUrl(subjectFile) : undefined
      const baseSettings = currentLayer.shadowSettings ?? {
        ...DEFAULT_SHADOW_SETTINGS,
        opacity: currentLayer.opacity,
        offsetX: currentLayer.offsetX,
        offsetY: currentLayer.offsetY,
      }
      const regen = await generateSubjectShadowLayer(
        subjectSrc,
        bgSrc,
        { ...baseSettings, autoFit: !currentLayer.shadowSourceSrc },
        origRefSrc
      )
      const finalSettings: ShadowSettings = { ...baseSettings, ...regen.shadowSettings }
      setLiveExtraLayer(null)
      updateSelectedImageExtraLayers((layers) =>
        layers.map((l) =>
          l.id === layerId
            ? {
                ...l,
                src: regen.shadowLayerSrc,
                opacity: finalSettings.opacity,
                offsetX: finalSettings.offsetX ?? 0,
                offsetY: finalSettings.offsetY ?? 0,
                shadowSettings: finalSettings,
                shadowEditedManually: false,
                shadowUnblurredSrc: undefined,
                shadowOriginalSrc: regen.shadowLayerSrc,
              }
            : l
        )
      )
    } finally {
      setIsUpdatingShadow(false)
    }
  }

  async function handleAddShadowForExtraLayer(parentLayerId: string) {
    const parentLayer = (selectedImage?.extraLayers ?? []).find((l) => l.id === parentLayerId)
    const bgSrc = selectedImage?.backgroundLayerSrc ?? selectedImage?.src
    if (!parentLayer || !bgSrc || isUpdatingShadow) return
    setIsUpdatingShadow(true)
    try {
      const existingLinked = (selectedImage?.extraLayers ?? []).find(
        (l) => l.linkedToLayerId === parentLayerId
      )
      const regen = await generateSubjectShadowLayer(parentLayer.src, bgSrc)
      const shadowSettings: ShadowSettings = {
        ...regen.shadowSettings,
        offsetX: parentLayer.offsetX ?? 0,
        offsetY: parentLayer.offsetY ?? 0,
      }
      if (existingLinked) {
        setLiveExtraLayer(null)
        updateSelectedImageExtraLayers((layers) =>
          layers.map((l) =>
            l.id === existingLinked.id
              ? {
                  ...l,
                  src: regen.shadowLayerSrc,
                  opacity: shadowSettings.opacity,
                  offsetX: parentLayer.offsetX ?? 0,
                  offsetY: parentLayer.offsetY ?? 0,
                  scale: parentLayer.scale ?? 100,
                  shadowSettings,
                  shadowEditedManually: false,
                  shadowUnblurredSrc: undefined,
                  shadowOriginalSrc: regen.shadowLayerSrc,
                  shadowSourceSrc: parentLayer.src,
                }
              : l
          )
        )
        toast.success("Shadow updated!")
        return
      }
      const shadowId = createExtraLayerId(selectedImage?.extraLayers)
      const newShadowLayer: ExtraImageLayer = {
        id: shadowId,
        name: `Shadow (${parentLayer.name})`.slice(0, 32),
        src: regen.shadowLayerSrc,
        visible: true,
        opacity: shadowSettings.opacity,
        blendMode: "multiply",
        placement: parentLayer.placement,
        offsetX: parentLayer.offsetX ?? 0,
        offsetY: parentLayer.offsetY ?? 0,
        scale: parentLayer.scale ?? 100,
        kind: "shadow",
        shadowSettings,
        shadowOriginalSrc: regen.shadowLayerSrc,
        shadowSourceSrc: parentLayer.src,
        linkedToLayerId: parentLayer.id,
      }
      setLiveExtraLayer(null)
      updateSelectedImageLayersState((img) => {
        const nextExtras = [...(img.extraLayers ?? []), newShadowLayer]
        const order = resolveLayerOrder(
          Boolean(img.shadowLayerSrc),
          img.extraLayers ?? [],
          img.layerOrder
        )
        const parentIdx = order.indexOf(`extra:${parentLayer.id}`)
        const nextOrder = [...order]
        if (parentIdx >= 0) {
          nextOrder.splice(parentIdx + 1, 0, `extra:${shadowId}`)
        } else {
          nextOrder.unshift(`extra:${shadowId}`)
        }
        return {
          extraLayers: nextExtras,
          layerOrder: nextOrder,
        }
      })
      toast.success("Realistic shadow added!")
    } finally {
      setIsUpdatingShadow(false)
    }
  }

  function handleDeleteExtraLayer(layerId: string) {
    if (liveExtraLayer?.layer.id === layerId) setLiveExtraLayer(null)
    updateSelectedImageLayersState((img) => {
      const removedIds = new Set(
        (img.extraLayers ?? [])
          .filter((l) => l.id === layerId || l.linkedToLayerId === layerId)
          .map((l) => `extra:${l.id}`)
      )
      return {
        extraLayers: (img.extraLayers ?? []).filter(
          (l) => l.id !== layerId && l.linkedToLayerId !== layerId
        ),
        layerOrder: img.layerOrder?.filter((id) => !removedIds.has(id)),
      }
    })
    if (adjustLayer === `extra:${layerId}`) {
      setAdjustLayer("all")
    }
  }

  function handleCommitLayerRename(layerId: string) {
    const trimmed = renameDraft.trim().slice(0, 32)
    setRenamingLayerId(null)
    if (!trimmed) return
    if (layerId.startsWith("extra:")) {
      handleUpdateExtraLayer(layerId.slice(6), { name: trimmed }, true)
      return
    }
    if (layerId === "subject" || layerId === "shadow" || layerId === "background") {
      updateSelectedImageLayersState((img) => ({
        layerNames: { ...(img.layerNames ?? {}), [layerId]: trimmed },
      }))
    }
  }

  function handleToggleLayerVisibility(layer: "subject" | "shadow" | "background") {
    if (!selectedImage) return
    if (layer === "subject") {
      updateSelectedImageLayersState((img) => ({
        subjectEnabled: img.subjectEnabled === false ? true : false,
      }))
      return
    }
    if (layer === "background") {
      updateSelectedImageLayersState((img) => ({
        backgroundEnabled: img.backgroundEnabled === false ? true : false,
      }))
      return
    }
    const nextEnabled = !(
      liveShadow && liveShadow.subjectSrc === selectedImage.subjectLayerSrc
        ? liveShadow.settings.enabled
        : (selectedImage.shadowSettings?.enabled ?? true)
    )
    if (liveShadow && liveShadow.subjectSrc === selectedImage.subjectLayerSrc) {
      setLiveShadow({
        ...liveShadow,
        settings: { ...liveShadow.settings, enabled: nextEnabled },
      })
    }
    updateSelectedImageLayersState((img) => ({
      shadowSettings: {
        ...(img.shadowSettings ?? DEFAULT_SHADOW_SETTINGS),
        enabled: nextEnabled,
      },
    }))
  }

  function handleSyncLayerVisibilityToAll() {
    if (selectedUploads.length < 2) return
    const subj = selectedImage?.subjectEnabled !== false
    const bg = selectedImage?.backgroundEnabled !== false
    const shad =
      (liveShadow && liveShadow.subjectSrc === selectedImage?.subjectLayerSrc
        ? liveShadow.settings.enabled
        : selectedImage?.shadowSettings?.enabled) !== false
    const targetIds = new Set(selectedUploads.map((u) => u.id))
    let matchedCount = 0
    for (const key of targetIds) {
      const entry = historyByRefId[key]
      const active = entry?.items[entry.index]
      if (
        active?.images.some(
          (img) => img.subjectLayerSrc || img.backgroundLayerSrc || img.shadowLayerSrc
        )
      ) {
        matchedCount += 1
      }
    }
    setHistoryByRefId((current) => {
      const next = { ...current }
      for (const key of Object.keys(next)) {
        if (!targetIds.has(key)) continue
        const entry = next[key]
        if (!entry || !entry.items[entry.index]) continue
        const items = [...entry.items]
        const active = items[entry.index]
        const nextImages = active.images.map((img) => {
          if (!img.subjectLayerSrc && !img.backgroundLayerSrc && !img.shadowLayerSrc) return img
          return {
            ...img,
            subjectEnabled: subj,
            backgroundEnabled: bg,
            shadowSettings: img.shadowSettings
              ? { ...img.shadowSettings, enabled: shad }
              : { ...DEFAULT_SHADOW_SETTINGS, enabled: shad },
          }
        })
        items[entry.index] = { ...active, images: nextImages }
        next[key] = { ...entry, items }
      }
      return next
    })
    toast.success(`Synced layer visibility to ${Math.max(1, matchedCount)} photo(s)`)
  }

  const generatedBatchItems = useMemo(
    () =>
      uploads
        .map((upload) => {
          const res = resultsByRefId[upload.id]
          const img = res?.images?.[0]
          if (!res || !img) return null
          return { upload, response: res, image: img }
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item)),
    [resultsByRefId, uploads]
  )

  const saveBatchItems = useMemo(() => {
    if (selectedUploads.length <= 1) return []
    const tickedIds = new Set(selectedUploads.map((u) => u.id))
    return generatedBatchItems.filter((item) => tickedIds.has(item.upload.id))
  }, [generatedBatchItems, selectedUploads])

  async function saveBlobToDestination(blob: Blob, fileName: string) {
    const safeName = makeSafeSaveFileName(fileName)

    if (saveDirectoryHandle) {
      const handleWithPerm = saveDirectoryHandle as FileSystemDirectoryHandle & {
        queryPermission?: (desc: { mode: "readwrite" }) => Promise<PermissionState>
        requestPermission?: (desc: { mode: "readwrite" }) => Promise<PermissionState>
      }
      if (handleWithPerm.queryPermission && handleWithPerm.requestPermission) {
        const perm = await handleWithPerm.queryPermission({ mode: "readwrite" })
        if (perm !== "granted") {
          await handleWithPerm.requestPermission({ mode: "readwrite" })
        }
      }
      let fileHandle: FileSystemFileHandle
      try {
        fileHandle = await saveDirectoryHandle.getFileHandle(safeName, { create: true })
      } catch {
        fileHandle = await saveDirectoryHandle.getFileHandle(
          makeAsciiFallbackFileName(safeName),
          { create: true }
        )
      }
      const writable = await fileHandle.createWritable()
      await writable.write(blob)
      await writable.close()
      return
    }
    const url = URL.createObjectURL(blob)
    try {
      const link = document.createElement("a")
      link.href = url
      link.download = safeName
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } finally {
      URL.revokeObjectURL(url)
    }
    await new Promise((r) => setTimeout(r, 120))
  }

  async function handleChooseSaveFolder() {
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>
      }
    ).showDirectoryPicker
    if (!picker) {
      toast.info("Browser ini tidak mendukung pemilihan folder langsung; file akan diunduh ke Downloads.")
      return
    }
    try {
      const dirHandle = await picker({ mode: "readwrite" })
      setSaveDirectoryHandle(dirHandle)
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return
      }
      toast.error(error instanceof Error ? error.message : "Failed to select folder.")
    }
  }

  async function bakeLayerAdjustmentsToImage<
    T extends GeneratedImage & {
      backgroundLayerSrc?: string
      subjectLayerSrc?: string
      shadowLayerSrc?: string
      shadowSettings?: ShadowSettings
      subjectOffset?: { x: number; y: number }
      extraLayers?: ExtraImageLayer[]
      layerOrder?: string[]
      layerNames?: Record<string, string>
      subjectEnabled?: boolean
      backgroundEnabled?: boolean
      layerAdjustments?: typeof DEFAULT_LAYER_ADJUSTMENTS
    },
  >(image: T): Promise<T> {
    const layerAdj = image.layerAdjustments
    if (!layerAdj) return image
    const hasLayerAdj = (["all", "subject", "background"] as const).some((k) => {
      const a = layerAdj[k]
      return (
        a.brightness !== 100 ||
        a.highlights !== 0 ||
        a.contrast !== 100 ||
        a.saturation !== 100 ||
        a.warmth !== 0 ||
        a.blur !== 0 ||
        a.vignette !== 0
      )
    })
    if (!hasLayerAdj) return image

    const bgFilter = [buildCssFilter(layerAdj.background), buildCssFilter(layerAdj.all)]
      .filter(Boolean)
      .join(" ")
    const fgFilter = [buildCssFilter(layerAdj.subject), buildCssFilter(layerAdj.all)]
      .filter(Boolean)
      .join(" ")
    const allVignette = layerAdj.all.vignette
    const backgroundVignette = layerAdj.background.vignette
    const useLayerSplit = Boolean(
      image.backgroundLayerSrc &&
        image.subjectLayerSrc &&
        (fgFilter ||
          bgFilter ||
          backgroundVignette > 0 ||
          layerAdj.subject.highlights !== 0 ||
          layerAdj.background.highlights !== 0 ||
          layerAdj.all.highlights !== 0 ||
          layerAdj.subject.warmth !== 0 ||
          layerAdj.background.warmth !== 0 ||
          layerAdj.all.warmth !== 0)
    )

    const bgBitmap = await loadImageBitmap(useLayerSplit ? image.backgroundLayerSrc! : image.src)
    const fgBitmap = useLayerSplit ? await loadImageBitmap(image.subjectLayerSrc!) : null
    const shBitmap =
      useLayerSplit && image.shadowLayerSrc && image.shadowSettings?.enabled !== false
        ? await loadImageBitmap(image.shadowLayerSrc)
        : null
    let canvas: OffscreenCanvas | null = null
    let bgCanvas: OffscreenCanvas | null = null
    let fgCanvas: OffscreenCanvas | null = null
    try {
      const drawVignette = (
        targetCtx: OffscreenCanvasRenderingContext2D,
        width: number,
        height: number,
        strength: number
      ) => {
        if (strength <= 0) return
        const cx = width / 2
        const cy = height / 2
        const radius = Math.hypot(cx, cy)
        const grad = targetCtx.createRadialGradient(cx, cy, radius * 0.35, cx, cy, radius)
        grad.addColorStop(0, "rgba(0,0,0,0)")
        grad.addColorStop(1, `rgba(0,0,0,${(strength / 100) * 0.85})`)
        targetCtx.fillStyle = grad
        targetCtx.fillRect(0, 0, width, height)
      }

      canvas = new OffscreenCanvas(bgBitmap.width, bgBitmap.height)
      const ctx = canvas.getContext("2d", { willReadFrequently: true })
      if (!ctx) return image

      let nextBackgroundLayerSrc = image.backgroundLayerSrc
      let nextSubjectLayerSrc = image.subjectLayerSrc

      if (useLayerSplit && fgBitmap) {
        bgCanvas = new OffscreenCanvas(bgBitmap.width, bgBitmap.height)
        const bgCtx = bgCanvas.getContext("2d", { willReadFrequently: true })
        if (bgCtx) {
          bgCtx.filter = bgFilter || "none"
          bgCtx.drawImage(bgBitmap, 0, 0, bgBitmap.width, bgBitmap.height)
          bgCtx.filter = "none"
          applyHighlightsToCanvas(
            bgCtx,
            bgBitmap.width,
            bgBitmap.height,
            Math.max(-100, Math.min(100, layerAdj.background.highlights + layerAdj.all.highlights))
          )
          applyTemperatureToCanvas(
            bgCtx,
            bgBitmap.width,
            bgBitmap.height,
            layerAdj.background.warmth + layerAdj.all.warmth
          )
          drawVignette(bgCtx, bgBitmap.width, bgBitmap.height, backgroundVignette)
          nextBackgroundLayerSrc = await blobToDataUrl(
            await bgCanvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })
          )
        }
        fgCanvas = new OffscreenCanvas(bgBitmap.width, bgBitmap.height)
        const fgCtx = fgCanvas.getContext("2d", { willReadFrequently: true })
        if (fgCtx) {
          fgCtx.filter = fgFilter || "none"
          fgCtx.drawImage(fgBitmap, 0, 0, bgBitmap.width, bgBitmap.height)
          fgCtx.filter = "none"
          applyHighlightsToCanvas(
            fgCtx,
            bgBitmap.width,
            bgBitmap.height,
            Math.max(-100, Math.min(100, layerAdj.subject.highlights + layerAdj.all.highlights))
          )
          applyTemperatureToCanvas(
            fgCtx,
            bgBitmap.width,
            bgBitmap.height,
            layerAdj.subject.warmth + layerAdj.all.warmth
          )
          nextSubjectLayerSrc = await blobToDataUrl(
            await fgCanvas.convertToBlob({ type: "image/png" })
          )
        }
        ctx.drawImage(bgCanvas, 0, 0, bgBitmap.width, bgBitmap.height)
        if (shBitmap) {
          const shOp = (image.shadowSettings?.opacity ?? DEFAULT_SHADOW_SETTINGS.opacity) / 100
          const shDx = Math.round(((image.shadowSettings?.offsetX ?? 0) / 100) * bgBitmap.width)
          const shDy = Math.round(((image.shadowSettings?.offsetY ?? 0) / 100) * bgBitmap.height)
          if (shOp > 0) {
            ctx.save()
            ctx.globalCompositeOperation = "multiply"
            ctx.globalAlpha = shOp
            ctx.drawImage(shBitmap, shDx, shDy, bgBitmap.width, bgBitmap.height)
            ctx.restore()
          }
          shBitmap.close()
        }
        const fgDx = Math.round(((image.subjectOffset?.x ?? 0) / 100) * bgBitmap.width)
        const fgDy = Math.round(((image.subjectOffset?.y ?? 0) / 100) * bgBitmap.height)
        ctx.drawImage(fgCanvas, fgDx, fgDy, bgBitmap.width, bgBitmap.height)
        drawVignette(ctx, bgBitmap.width, bgBitmap.height, allVignette)
      } else {
        ctx.filter = buildCssFilter(layerAdj.all) || "none"
        ctx.drawImage(bgBitmap, 0, 0, bgBitmap.width, bgBitmap.height)
        ctx.filter = "none"
        applyHighlightsToCanvas(ctx, bgBitmap.width, bgBitmap.height, layerAdj.all.highlights)
        applyTemperatureToCanvas(ctx, bgBitmap.width, bgBitmap.height, layerAdj.all.warmth)
        drawVignette(ctx, bgBitmap.width, bgBitmap.height, allVignette)
      }
      ctx.filter = "none"
      const outBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })
      const dataUrl = await blobToDataUrl(outBlob)
      return {
        ...image,
        src: dataUrl,
        backgroundLayerSrc: nextBackgroundLayerSrc,
        subjectLayerSrc: nextSubjectLayerSrc,
      }
    } finally {
      bgBitmap.close()
      fgBitmap?.close()
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
      }
      if (bgCanvas) {
        bgCanvas.width = 0
        bgCanvas.height = 0
      }
      if (fgCanvas) {
        fgCanvas.width = 0
        fgCanvas.height = 0
      }
    }
  }

  async function exportImageFormats(
    rawImage: GeneratedImage & {
      backgroundLayerSrc?: string
      subjectLayerSrc?: string
      shadowLayerSrc?: string
      shadowSettings?: ShadowSettings
      subjectOffset?: { x: number; y: number }
      extraLayers?: ExtraImageLayer[]
      layerOrder?: string[]
      layerNames?: Record<string, string>
      subjectEnabled?: boolean
      backgroundEnabled?: boolean
      layerAdjustments?: typeof DEFAULT_LAYER_ADJUSTMENTS
    },
    baseName: string,
    chosen: readonly ("jpeg" | "png" | "webp" | "psd")[],
    originalFile?: File
  ) {
    const image = await bakeLayerAdjustmentsToImage(rawImage)
    const rasterFormats = chosen.filter((f): f is "jpeg" | "png" | "webp" => f !== "psd")
    if (rasterFormats.length > 0) {
      // Ensure raster exports always include the latest live/unbaked shadow & subject settings.
      const rasterSrc =
        image.backgroundLayerSrc && image.subjectLayerSrc
          ? await compositeLayeredResult({
              backgroundSrc: image.backgroundLayerSrc,
              subjectSrc: image.subjectLayerSrc,
              shadowSrc: image.shadowLayerSrc,
              shadowOpacity: image.shadowSettings?.opacity ?? DEFAULT_SHADOW_SETTINGS.opacity,
              shadowEnabled: image.shadowSettings?.enabled ?? true,
              subjectEnabled: image.subjectEnabled !== false,
              backgroundEnabled: image.backgroundEnabled !== false,
              shadowOffsetX: image.shadowSettings?.offsetX ?? 0,
              shadowOffsetY: image.shadowSettings?.offsetY ?? 0,
              subjectOffsetX: image.subjectOffset?.x ?? 0,
              subjectOffsetY: image.subjectOffset?.y ?? 0,
              extraLayers: image.extraLayers,
              layerOrder: image.layerOrder,
              format: "png",
            })
          : image.src
      const res = await fetch(rasterSrc)
      const blob = await res.blob()
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" })
      let canvas: OffscreenCanvas | null = null
      try {
        canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const ctx = canvas.getContext("2d", { willReadFrequently: true })
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height)
          for (const fmt of rasterFormats) {
            const mime =
              fmt === "jpeg" ? "image/jpeg" : fmt === "webp" ? "image/webp" : "image/png"
            const outBlob = await canvas.convertToBlob({ type: mime, quality: 0.95 })
            await saveBlobToDestination(outBlob, `${baseName}.${fmt}`)
          }
        }
      } finally {
        bitmap.close()
        if (canvas) {
          canvas.width = 0
          canvas.height = 0
        }
      }
    }

    if (chosen.includes("psd")) {
      const { exportResultAsPsd } = await import("@/lib/psd-export")
      const originalLayerSrc = originalFile ? await blobToDataUrl(originalFile) : undefined
      await exportResultAsPsd({
        src: image.src,
        originalLayerSrc,
        backgroundLayerSrc: image.backgroundLayerSrc,
        subjectLayerSrc: image.subjectLayerSrc,
        shadowLayerSrc: image.shadowLayerSrc,
        shadowOpacity: image.shadowSettings?.opacity ?? DEFAULT_SHADOW_SETTINGS.opacity,
        shadowEnabled: image.shadowSettings?.enabled ?? true,
        subjectEnabled: image.subjectEnabled !== false,
        backgroundEnabled: image.backgroundEnabled !== false,
        shadowOffsetX: image.shadowSettings?.offsetX ?? 0,
        shadowOffsetY: image.shadowSettings?.offsetY ?? 0,
        subjectOffsetX: image.subjectOffset?.x ?? 0,
        subjectOffsetY: image.subjectOffset?.y ?? 0,
        extraLayers: image.extraLayers,
        layerOrder: image.layerOrder,
        layerNames: image.layerNames,
        fileName: `${baseName}.psd`,
        onSaveBlob: saveDirectoryHandle
          ? async (blob, name) => saveBlobToDestination(blob, name)
          : undefined,
      })
      if (!saveDirectoryHandle) {
        await new Promise((r) => setTimeout(r, 150))
      }
    }
  }

  async function handleSaveAllResults() {
    if (saveBatchItems.length === 0 || isExportingPsd) return
    const chosen = (["jpeg", "png", "webp", "psd"] as const).filter((f) => saveFormats[f])
    if (chosen.length === 0) return
    setIsExportingPsd(true)
    setIsSaveMenuOpen(false)
    const toastId = toast.loading(`Saving ${saveBatchItems.length} results...`)
    try {
      const usedBaseNames = new Set<string>()
      for (let i = 0; i < saveBatchItems.length; i += 1) {
        const { upload, image } = saveBatchItems[i]
        const rawBase = `${upload.file.name.replace(/\.[^.]+$/, "")}-result`
        let uniqueBase = rawBase
        let suffix = 2
        while (usedBaseNames.has(uniqueBase)) {
          uniqueBase = `${rawBase}-${suffix}`
          suffix += 1
        }
        usedBaseNames.add(uniqueBase)
        const liveExtras =
          upload.id === activeHistoryKey && liveExtraLayer?.historyKey === activeHistoryKey
            ? (image.extraLayers ?? []).map((l) =>
                l.id === liveExtraLayer.layer.id
                  ? liveExtraLayer.layer
                  : liveExtraLayer.linkedLayer?.id === l.id
                    ? liveExtraLayer.linkedLayer
                    : l
              )
            : image.extraLayers
        const imageToExport =
          upload.id === activeHistoryKey
            ? {
                ...image,
                shadowLayerSrc: activeShadowPreviewSrc ?? image.shadowLayerSrc,
                shadowSettings: activeShadowSettings,
                subjectOffset: activeSubjectOffset,
                extraLayers: liveExtras,
                layerAdjustments: layerAdjustmentsByRefId[upload.id] ?? image.layerAdjustments,
              }
            : {
                ...image,
                layerAdjustments: layerAdjustmentsByRefId[upload.id] ?? image.layerAdjustments,
              }
        await exportImageFormats(imageToExport, uniqueBase, chosen, upload.file)
      }
      const targetNote = saveDirectoryHandle ? ` to "${saveDirectoryHandle.name}"` : ""
      toast.success(
        `Saved ${saveBatchItems.length} images (${chosen.map((f) => f.toUpperCase()).join(", ")})${targetNote}`
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save all.")
    } finally {
      toast.dismiss(toastId)
      setIsExportingPsd(false)
    }
  }

  async function handleDownloadSelectedFormats() {
    if (!selectedImage || isExportingPsd) return
    const chosen = (["jpeg", "png", "webp", "psd"] as const).filter((f) => saveFormats[f])
    if (chosen.length === 0) return
    setIsExportingPsd(true)
    setIsSaveMenuOpen(false)
    try {
      const baseName =
        activePreviewUpload?.file.name.replace(/\.[^.]+$/, "") ??
        `fci-${selectedImageIndex + 1}`

      const originalFile =
        uploads.find((u) => u.id === activeHistoryKey)?.file ??
        activePreviewUpload?.file ??
        selectedUploads[0]?.file
      const liveSelectedExtras =
        liveExtraLayer?.historyKey === activeHistoryKey
          ? (selectedImage.extraLayers ?? []).map((l) =>
              l.id === liveExtraLayer.layer.id
                ? liveExtraLayer.layer
                : liveExtraLayer.linkedLayer?.id === l.id
                  ? liveExtraLayer.linkedLayer
                  : l
            )
          : selectedImage.extraLayers
      const imageToExport = {
        ...selectedImage,
        shadowLayerSrc: activeShadowPreviewSrc ?? selectedImage.shadowLayerSrc,
        shadowSettings: activeShadowSettings,
        subjectOffset: activeSubjectOffset,
        extraLayers: liveSelectedExtras,
        layerAdjustments: layerAdjustmentsByRefId[activeHistoryKey] ?? selectedImage.layerAdjustments,
      }
      await exportImageFormats(imageToExport, baseName, chosen, originalFile)
      const targetNote = saveDirectoryHandle ? ` to "${saveDirectoryHandle.name}"` : ""
      toast.success(`Saved ${chosen.map((f) => f.toUpperCase()).join(", ")}${targetNote}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save.")
    } finally {
      setIsExportingPsd(false)
    }
  }

  async function handleRetryDraftComposite() {
    const subjectFile =
      uploads.find((u) => u.id === activeHistoryKey)?.file ??
      activePreviewUpload?.file ??
      selectedUploads[0]?.file
    const bgSrc = selectedImage?.backgroundLayerSrc ?? selectedImage?.src
    if (!selectedImage || !result || !subjectFile || !bgSrc || isHarmonizing) return

    setIsHarmonizing(true)
    const toastId = toast.loading("Retrying subject cutout & composite...")
    try {
      const rawSubjectLayerSrc = await cutoutOriginalSubjectDataUrl(subjectFile)
      const originalShadowRefSrc = await blobToDataUrl(subjectFile)
      const {
        subjectLayerSrc,
        backgroundLayerSrc: compactBgSrc,
        subjectFit,
      } = await harmonizeSubjectWithBackground(rawSubjectLayerSrc, bgSrc, 0.55, {
        cleanPlate: true,
        originalSrc: originalShadowRefSrc,
      })
      const { shadowLayerSrc, shadowSettings } = await generateSubjectShadowLayer(
        subjectLayerSrc,
        compactBgSrc,
        undefined,
        originalShadowRefSrc
      )
      const compositedSrc = await compositeLayeredResult({
        backgroundSrc: compactBgSrc,
        subjectSrc: subjectLayerSrc,
        shadowSrc: shadowLayerSrc,
        shadowOpacity: shadowSettings.opacity,
        shadowEnabled: shadowSettings.enabled,
      })
      const updatedDraftImage = {
        ...selectedImage,
        src: compositedSrc,
        backgroundLayerSrc: compactBgSrc,
        subjectLayerSrc,
        rawSubjectLayerSrc,
        shadowLayerSrc,
        shadowSettings,
        shadowOriginalSrc: shadowLayerSrc,
        subjectFit,
        isDraft: false,
        draftReason: undefined,
      }
      const retriedResponse: StudioResponse = {
        ...result,
        generation: result.generation + 1,
        images: result.images.map((img, idx) =>
          idx === selectedImageIndex ? updatedDraftImage : img
        ),
      }
      setHistoryByRefId((current) => {
        const entry = current[activeHistoryKey]
        const kept = entry ? entry.items.slice(0, entry.index + 1) : []
        const items = [...kept, retriedResponse].slice(-12)
        return { ...current, [activeHistoryKey]: { items, index: items.length - 1 } }
      })
      toast.success("Subject composite restored.")
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Retry subject composite failed."
      logAppEvent({ level: "error", source: "Subject Composite", message: msg })
      toast.error(msg)
    } finally {
      toast.dismiss(toastId)
      setIsHarmonizing(false)
    }
  }

  async function handleAutoMatchSubject() {
    if (
      !selectedImage?.backgroundLayerSrc ||
      !selectedImage?.subjectLayerSrc ||
      !result ||
      isHarmonizing
    ) {
      return
    }
    setIsHarmonizing(true)
    const toastId = toast.loading("Matching subject tone to background...")
    try {
      const sourceSubjectSrc = selectedImage.rawSubjectLayerSrc ?? selectedImage.subjectLayerSrc
      const { subjectLayerSrc } = await harmonizeSubjectWithBackground(
        sourceSubjectSrc,
        selectedImage.backgroundLayerSrc,
        0.55,
        { cleanPlate: true }
      )
      const shadowSettings = selectedImage.shadowSettings ?? DEFAULT_SHADOW_SETTINGS
      const compositedSrc = await compositeLayeredResult({
        backgroundSrc: selectedImage.backgroundLayerSrc,
        subjectSrc: subjectLayerSrc,
        shadowSrc: selectedImage.shadowLayerSrc,
        shadowOpacity: shadowSettings.opacity,
        shadowEnabled: shadowSettings.enabled,
        subjectEnabled: selectedImage.subjectEnabled !== false,
        backgroundEnabled: selectedImage.backgroundEnabled !== false,
        shadowOffsetX: shadowSettings.offsetX ?? 0,
        shadowOffsetY: shadowSettings.offsetY ?? 0,
        subjectOffsetX: selectedImage.subjectOffset?.x ?? 0,
        subjectOffsetY: selectedImage.subjectOffset?.y ?? 0,
        extraLayers: selectedImage.extraLayers,
        layerOrder: selectedImage.layerOrder,
      })
      const updatedHarmonizedImage = {
        ...selectedImage,
        src: compositedSrc,
        subjectLayerSrc,
        rawSubjectLayerSrc: sourceSubjectSrc,
      }
      const harmonizedResponse: StudioResponse = {
        ...result,
        generation: result.generation + 1,
        images: result.images.map((img, idx) =>
          idx === selectedImageIndex ? updatedHarmonizedImage : img
        ),
      }
      setHistoryByRefId((current) => {
        const entry = current[activeHistoryKey]
        const kept = entry ? entry.items.slice(0, entry.index + 1) : []
        const items = [...kept, harmonizedResponse].slice(-12)
        return { ...current, [activeHistoryKey]: { items, index: items.length - 1 } }
      })
      toast.success("Subject matched to background")
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to match subject color."
      )
    } finally {
      toast.dismiss(toastId)
      setIsHarmonizing(false)
    }
  }

  async function handleApplySubjectEraser({
    subjectLayerSrc,
    shadowLayerSrc: editedShadowLayerSrc,
    shadowEdited,
    compositedSrc,
  }: {
    subjectLayerSrc: string
    shadowLayerSrc?: string
    shadowEdited?: boolean
    compositedSrc: string
  }) {
    if (!selectedImage || !result) return
    const isCutoutOnly = result.model === "ben2-cutout"
    let nextShadowLayerSrc = editedShadowLayerSrc ?? selectedImage.shadowLayerSrc
    let nextShadowSettings = activeShadowSettings
    let nextCompositedSrc = isCutoutOnly ? subjectLayerSrc : compositedSrc

    if (
      !isCutoutOnly &&
      !editedShadowLayerSrc &&
      !selectedImage.shadowEditedManually &&
      selectedImage.backgroundLayerSrc &&
      selectedImage.shadowLayerSrc
    ) {
      try {
        const subjectFile =
          uploads.find((u) => u.id === activeHistoryKey)?.file ??
          activePreviewUpload?.file ??
          selectedUploads[0]?.file
        const origRefSrc = subjectFile ? await blobToDataUrl(subjectFile) : undefined
        const regenerated = await generateSubjectShadowLayer(
          subjectLayerSrc,
          selectedImage.backgroundLayerSrc,
          selectedImage.shadowSettings,
          origRefSrc
        )
        nextShadowLayerSrc = regenerated.shadowLayerSrc
        nextShadowSettings = regenerated.shadowSettings
        nextCompositedSrc = await compositeLayeredResult({
          backgroundSrc: selectedImage.backgroundLayerSrc,
          subjectSrc: subjectLayerSrc,
          shadowSrc: nextShadowLayerSrc,
          shadowOpacity: nextShadowSettings.opacity,
          shadowEnabled: nextShadowSettings.enabled,
        })
      } catch {
        // Fallback to eraser's direct composite if shadow regeneration fails.
      }
    }

    const nextEditedManually = shadowEdited ? true : selectedImage.shadowEditedManually
    const editingExtraShadow = Boolean(eraserTargetExtraId && editedShadowLayerSrc)
    const nextExtraLayers = editingExtraShadow
      ? (selectedImage.extraLayers ?? []).map((l) =>
          l.id === eraserTargetExtraId
            ? {
                ...l,
                src: editedShadowLayerSrc!,
                shadowEditedManually: shadowEdited ? true : l.shadowEditedManually,
                shadowUnblurredSrc: shadowEdited ? editedShadowLayerSrc : l.shadowUnblurredSrc,
                shadowOriginalSrc: l.shadowOriginalSrc ?? l.src,
                shadowSettings:
                  shadowEdited && l.shadowSettings
                    ? {
                        ...l.shadowSettings,
                        anchorOffsetX: l.offsetX ?? l.shadowSettings.offsetX ?? 0,
                        anchorOffsetY: l.offsetY ?? l.shadowSettings.offsetY ?? 0,
                      }
                    : l.shadowSettings,
              }
            : l
        )
      : selectedImage.extraLayers
    const updatedErasedImage = {
      ...selectedImage,
      src: nextCompositedSrc,
      backgroundLayerSrc: isCutoutOnly ? undefined : selectedImage.backgroundLayerSrc,
      subjectLayerSrc,
      shadowLayerSrc: editingExtraShadow ? selectedImage.shadowLayerSrc : nextShadowLayerSrc,
      shadowSettings: editingExtraShadow
        ? selectedImage.shadowSettings
        : shadowEdited && nextShadowSettings
          ? {
              ...nextShadowSettings,
              anchorOffsetX: nextShadowSettings.offsetX ?? 0,
              anchorOffsetY: nextShadowSettings.offsetY ?? 0,
            }
          : nextShadowSettings,
      shadowEditedManually: editingExtraShadow
        ? selectedImage.shadowEditedManually
        : nextEditedManually,
      shadowUnblurredSrc: editingExtraShadow
        ? selectedImage.shadowUnblurredSrc
        : shadowEdited
          ? editedShadowLayerSrc
          : selectedImage.shadowUnblurredSrc,
      shadowOriginalSrc:
        selectedImage.shadowOriginalSrc ?? activeShadowPreviewSrc ?? selectedImage.shadowLayerSrc,
      extraLayers: nextExtraLayers,
      subjectOffset: activeSubjectOffset,
    }
    const nextResponse: StudioResponse = {
      ...result,
      generation: result.generation + 1,
      images: result.images.map((img, idx) =>
        idx === selectedImageIndex ? updatedErasedImage : img
      ),
    }
    setHistoryByRefId((current) => {
      const entry = current[activeHistoryKey]
      const kept = entry ? entry.items.slice(0, entry.index + 1) : []
      const items = [...kept, nextResponse].slice(-12)
      return { ...current, [activeHistoryKey]: { items, index: items.length - 1 } }
    })
    if (liveShadow?.subjectSrc === selectedImage.subjectLayerSrc) {
      setLiveShadow(null)
    }
    if (liveSubjectOffset?.subjectSrc === selectedImage.subjectLayerSrc) {
      setLiveSubjectOffset(null)
    }
    if (liveExtraLayer?.layer.id === eraserTargetExtraId) {
      setLiveExtraLayer(null)
    }
    setEraserTargetExtraId(null)
    setIsSubjectEraserOpen(false)
    toast.success("Subject edge cleaned")
  }

  const shadowLayered = Boolean(selectedImage?.shadowLayerSrc)
  const activeShadowSettings =
    liveShadow && liveShadow.subjectSrc === selectedImage?.subjectLayerSrc
      ? liveShadow.settings
      : (selectedImage?.shadowSettings ?? DEFAULT_SHADOW_SETTINGS)
  const showSubjectLayer = selectedImage?.subjectEnabled !== false
  const showShadowLayer = activeShadowSettings.enabled !== false
  const showBackgroundLayer = selectedImage?.backgroundEnabled !== false
  const activeShadowPreviewSrc =
    liveShadow && liveShadow.subjectSrc === selectedImage?.subjectLayerSrc && liveShadow.previewSrc
      ? liveShadow.previewSrc
      : selectedImage?.shadowLayerSrc
  const activeSubjectOffset =
    liveSubjectOffset && liveSubjectOffset.subjectSrc === selectedImage?.subjectLayerSrc
      ? { x: liveSubjectOffset.x, y: liveSubjectOffset.y }
      : (selectedImage?.subjectOffset ?? { x: 0, y: 0 })
  const activeBackgroundOffset =
    liveBackgroundOffset &&
    liveBackgroundOffset.backgroundSrc === selectedImage?.backgroundLayerSrc
      ? { x: liveBackgroundOffset.x, y: liveBackgroundOffset.y }
      : (selectedImage?.backgroundOffset ?? { x: 0, y: 0 })
  const hasBackgroundOffset =
    Math.abs(activeBackgroundOffset.x) > 0.01 || Math.abs(activeBackgroundOffset.y) > 0.01
  const activeExtraLayers = useMemo(() => {
    const base = selectedImage?.extraLayers ?? []
    if (!liveExtraLayer || liveExtraLayer.historyKey !== activeHistoryKey) return base
    return base.map((l) =>
      l.id === liveExtraLayer.layer.id
        ? liveExtraLayer.layer
        : liveExtraLayer.linkedLayer?.id === l.id
          ? liveExtraLayer.linkedLayer
          : l
    )
  }, [activeHistoryKey, liveExtraLayer, selectedImage?.extraLayers])
  const hasSubjectOffset =
    Math.abs(activeSubjectOffset.x) > 0.01 || Math.abs(activeSubjectOffset.y) > 0.01

  const isInlineEraserActive = Boolean(
    isSubjectEraserOpen &&
      selectedImage?.subjectLayerSrc &&
      (selectedImage?.backgroundLayerSrc || result?.model === "ben2-cutout")
  )

  const canMoveActiveLayer = Boolean(
    selectedImage &&
      !isInlineEraserActive &&
      (adjustLayer === "subject" ||
        (adjustLayer === "background" && selectedImage.backgroundLayerSrc && showBackgroundLayer) ||
        (adjustLayer === "shadow" && selectedImage.shadowLayerSrc && showShadowLayer) ||
        adjustLayer.startsWith("extra:"))
  )
  const moveToolEnabled = isMoveToolActive && canMoveActiveLayer

  const getActiveLayerPosition = useCallback((): { x: number; y: number } => {
    if (adjustLayer === "background") {
      return { x: activeBackgroundOffset.x, y: activeBackgroundOffset.y }
    }
    if (adjustLayer === "shadow") {
      return {
        x: activeShadowSettings.offsetX ?? 0,
        y: activeShadowSettings.offsetY ?? 0,
      }
    }
    if (adjustLayer.startsWith("extra:")) {
      const id = adjustLayer.slice("extra:".length)
      const layer = activeExtraLayers.find((l) => l.id === id)
      return { x: layer?.offsetX ?? 0, y: layer?.offsetY ?? 0 }
    }
    return { x: activeSubjectOffset.x, y: activeSubjectOffset.y }
  }, [activeBackgroundOffset.x, activeBackgroundOffset.y, activeExtraLayers, activeShadowSettings.offsetX, activeShadowSettings.offsetY, activeSubjectOffset.x, activeSubjectOffset.y, adjustLayer])

  const setActiveLayerPosition = useCallback(
    (rawX: number, rawY: number, commit = false) => {
      const round1 = (v: number) => Math.round(v * 10) / 10
      const x = round1(Math.max(-150, Math.min(150, rawX)))
      const y = round1(Math.max(-150, Math.min(150, rawY)))
      if (adjustLayer === "background") {
        handleUpdateBackgroundOffset({ x, y }, commit)
        return
      }
      if (adjustLayer === "shadow") {
        void handleUpdateShadowSettings(
          { offsetX: x, offsetY: y },
          commit ? { bakeComposite: true } : undefined
        )
        return
      }
      if (adjustLayer.startsWith("extra:")) {
        const id = adjustLayer.slice("extra:".length)
        handleUpdateExtraLayer(id, { offsetX: x, offsetY: y }, commit)
        return
      }
      handleUpdateSubjectOffset({ x, y }, commit)
    },
    [adjustLayer, handleUpdateBackgroundOffset, handleUpdateExtraLayer, handleUpdateShadowSettings, handleUpdateSubjectOffset]
  )

  const canRevertMove = Boolean(
    moveToolEnabled &&
      preMoveSnapshot &&
      preMoveSnapshot.historyKey === activeHistoryKey &&
      preMoveSnapshot.layer === adjustLayer &&
      (Math.abs(getActiveLayerPosition().x - preMoveSnapshot.x) > 0.05 ||
        Math.abs(getActiveLayerPosition().y - preMoveSnapshot.y) > 0.05)
  )

  function handleToggleMoveTool() {
    if (isMoveToolActive) {
      setIsMoveToolActive(false)
      setPreMoveSnapshot(null)
      return
    }
    const pos = getActiveLayerPosition()
    setPreMoveSnapshot({
      historyKey: activeHistoryKey,
      layer: adjustLayer,
      x: pos.x,
      y: pos.y,
    })
    setIsMoveToolActive(true)
  }

  function handleRevertMove() {
    if (
      !preMoveSnapshot ||
      preMoveSnapshot.historyKey !== activeHistoryKey ||
      preMoveSnapshot.layer !== adjustLayer
    ) {
      return
    }
    setActiveLayerPosition(preMoveSnapshot.x, preMoveSnapshot.y, true)
  }

  useEffect(() => {
    if (!moveToolEnabled || isGenerating) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return
      }
      const step = event.shiftKey ? 1 : 0.2
      const pos = getActiveLayerPosition()
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        setActiveLayerPosition(pos.x - step, pos.y, true)
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        setActiveLayerPosition(pos.x + step, pos.y, true)
      } else if (event.key === "ArrowUp") {
        event.preventDefault()
        setActiveLayerPosition(pos.x, pos.y - step, true)
      } else if (event.key === "ArrowDown") {
        event.preventDefault()
        setActiveLayerPosition(pos.x, pos.y + step, true)
      } else if (event.key === "Escape" || event.key === "Enter") {
        event.preventDefault()
        setIsMoveToolActive(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [getActiveLayerPosition, isGenerating, moveToolEnabled, setActiveLayerPosition])

  const moveLayerBinding = useMemo(() => {
    if (!moveToolEnabled) return null
    const pos = getActiveLayerPosition()
    return {
      active: true,
      x: pos.x,
      y: pos.y,
      onMove: setActiveLayerPosition,
    }
  }, [getActiveLayerPosition, moveToolEnabled, setActiveLayerPosition])

  useEffect(() => {
    if (isInlineEraserActive || isGenerating) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const k = event.key.toLowerCase()
        if (k === "z" && !event.shiftKey) {
          event.preventDefault()
          stepResultHistory(activeHistoryKey, -1)
        } else if ((k === "z" && event.shiftKey) || k === "y") {
          event.preventDefault()
          stepResultHistory(activeHistoryKey, 1)
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [activeHistoryKey, isGenerating, isInlineEraserActive, stepResultHistory])
  const eraserTargetExtra = eraserTargetExtraId
    ? activeExtraLayers.find((l) => l.id === eraserTargetExtraId)
    : undefined
  const inlineEraser = useInlineEdgeEraser({
    open: isInlineEraserActive,
    backgroundSrc: selectedImage?.backgroundLayerSrc || selectedImage?.subjectLayerSrc,
    subjectSrc: selectedImage?.subjectLayerSrc,
    shadowSrc: eraserTargetExtra ? eraserTargetExtra.src : activeShadowPreviewSrc,
    shadowOpacity: eraserTargetExtra
      ? eraserTargetExtra.opacity
      : activeShadowSettings.opacity,
    shadowEnabled: eraserTargetExtra
      ? eraserTargetExtra.visible
      : showShadowLayer && activeShadowSettings.enabled,
    shadowBlendMode: eraserTargetExtra ? eraserTargetExtra.blendMode : "multiply",
    editingExtraId: eraserTargetExtra ? eraserTargetExtra.id : null,
    shadowRestoreSrc: eraserTargetExtra
      ? (eraserTargetExtra.shadowOriginalSrc ??
          (eraserTargetExtra.kind === "shadow"
            ? selectedImage?.shadowOriginalSrc
            : eraserTargetExtra.src))
      : selectedImage?.shadowOriginalSrc,
    onRequestShadowRestoreSrc:
      (!eraserTargetExtra || eraserTargetExtra.kind === "shadow") &&
      selectedImage?.subjectLayerSrc &&
      selectedImage?.backgroundLayerSrc
        ? async () => {
            const subj = selectedImage.subjectLayerSrc!
            const bg = selectedImage.backgroundLayerSrc!
            const s = eraserTargetExtra?.shadowSettings ?? activeShadowSettings
            if (hasCastShadowCache(subj)) {
              return renderCastShadowFast(subj, s, "full")
            }
            const res = await generateSubjectShadowLayer(subj, bg, { ...s, autoFit: false })
            return res.shadowLayerSrc
          }
        : undefined,
    originalSrc: activePreviewUpload?.url ?? selectedUploads[0]?.url,
    subjectFit: selectedImage?.subjectFit,
    cutoutOnly: result?.model === "ben2-cutout",
    initialEditTarget: eraserInitialTarget,
    pan: canvasPan,
    onPanChange: setCanvasPan,
    onApply: handleApplySubjectEraser,
    onClose: () => {
      setIsSubjectEraserOpen(false)
      setEraserTargetExtraId(null)
    },
  })

  // Pre-warm cast silhouette cache silently once per selected image so first slider drag is instant.
  useEffect(() => {
    const subjSrc = selectedImage?.subjectLayerSrc
    const bgSrc = selectedImage?.backgroundLayerSrc
    if (!subjSrc || !bgSrc || !selectedImage?.shadowLayerSrc) return
    if (hasCastShadowCache(subjSrc) || shadowWarmingRef.current === subjSrc) return
    shadowWarmingRef.current = subjSrc
    const s = selectedImage.shadowSettings ?? DEFAULT_SHADOW_SETTINGS
    void generateSubjectShadowLayer(subjSrc, bgSrc, { ...s, autoFit: false }).finally(() => {
      if (shadowWarmingRef.current === subjSrc) {
        shadowWarmingRef.current = null
      }
    })
  }, [
    selectedImage?.subjectLayerSrc,
    selectedImage?.backgroundLayerSrc,
    selectedImage?.shadowLayerSrc,
    selectedImage?.shadowSettings,
  ])

  useEffect(() => {
    return () => {
      if (shadowBakeTimerRef.current !== null) {
        window.clearTimeout(shadowBakeTimerRef.current)
      }
    }
  }, [])

  function scheduleQuietShadowBake(
    historyKey: string,
    imageIndex: number,
    backgroundSrc: string,
    subjectSrc: string,
    shadowSrc: string | undefined,
    settings: ShadowSettings,
    subjectOffset: { x: number; y: number } = { x: 0, y: 0 }
  ) {
    if (shadowBakeTimerRef.current !== null) {
      window.clearTimeout(shadowBakeTimerRef.current)
    }
    shadowBakeTimerRef.current = window.setTimeout(() => {
      shadowBakeTimerRef.current = null
      void compositeLayeredResult({
        backgroundSrc,
        subjectSrc,
        shadowSrc,
        shadowOpacity: settings.opacity,
        shadowEnabled: settings.enabled,
        shadowOffsetX: settings.offsetX ?? 0,
        shadowOffsetY: settings.offsetY ?? 0,
        subjectOffsetX: subjectOffset.x,
        subjectOffsetY: subjectOffset.y,
      }).then(async (nextCompositedSrc) => {
        const compactedSrc = await compactDataUrlsToBlobUrls(nextCompositedSrc)
        setHistoryByRefId((current) => {
          const entry = current[historyKey]
          if (!entry) return current
          const items = [...entry.items]
          const active = items[entry.index]
          if (!active || !active.images[imageIndex]) return current
          if (active.images[imageIndex].subjectLayerSrc !== subjectSrc) return current
          const nextImages = [...active.images]
          nextImages[imageIndex] = {
            ...nextImages[imageIndex],
            src: compactedSrc,
          }
          items[entry.index] = { ...active, images: nextImages }
          return { ...current, [historyKey]: { ...entry, items } }
        })
      })
    }, 650)
  }

  const manualShadowLiveBusyRef = useRef(false)
  const manualShadowLivePendingRef = useRef<{
    subjectSrc: string
    baseSrc: string
    nextSettings: ShadowSettings
    origSettings: ShadowSettings
  } | null>(null)

  async function runLiveManualShadow(
    first: NonNullable<typeof manualShadowLivePendingRef.current>
  ) {
    if (manualShadowLiveBusyRef.current) {
      manualShadowLivePendingRef.current = first
      return
    }
    manualShadowLiveBusyRef.current = true
    try {
      let job: typeof manualShadowLivePendingRef.current = first
      while (job) {
        const url = await renderBlurredShadowDataUrl(job.baseSrc, job.nextSettings.blur, "preview", {
          skewDeg: (job.nextSettings.directionDeg ?? 0) - (job.origSettings.directionDeg ?? 0),
          scaleX:
            (job.nextSettings.widthPct ?? 100) / Math.max(1, job.origSettings.widthPct ?? 100),
          scaleY: (job.nextSettings.depth ?? 0.36) / Math.max(0.05, job.origSettings.depth ?? 0.36),
        }).catch(() => null)
        if (url) {
          const done = job
          setLiveShadow((prev) =>
            prev && prev.subjectSrc === done.subjectSrc ? { ...prev, previewSrc: url } : prev
          )
        }
        job = manualShadowLivePendingRef.current
        manualShadowLivePendingRef.current = null
      }
    } finally {
      manualShadowLiveBusyRef.current = false
    }
  }

  async function runLiveShadow(first: ShadowLiveJob) {
    if (shadowLiveBusyRef.current) {
      shadowLivePendingRef.current = first
      return
    }
    shadowLiveBusyRef.current = true
    try {
      let job: ShadowLiveJob | null = first
      while (job) {
        const src = await renderCastShadowFast(job.subjectSrc, job.settings, "preview")
        if (src) {
          const done = job
          setLiveShadow((prev) =>
            prev && prev.subjectSrc === done.subjectSrc
              ? { ...prev, previewSrc: src }
              : { subjectSrc: done.subjectSrc, settings: done.settings, previewSrc: src }
          )
        }
        job = shadowLivePendingRef.current
        shadowLivePendingRef.current = null
      }
    } finally {
      shadowLiveBusyRef.current = false
    }
  }

  function getEffectiveBackgroundSrcForShadow(): string | undefined {
    if (!selectedImage) return undefined
    return (
      selectedImage.backgroundLayerSrc ??
      selectedImage.extraLayers?.find(
        (l) => l.visible && (l.kind === "background" || l.placement === "below-subject")
      )?.src ??
      selectedImage.src
    )
  }

  async function handleAddShadowForSubject() {
    const bgSrc = getEffectiveBackgroundSrcForShadow()
    if (!selectedImage?.subjectLayerSrc || !bgSrc || !result || isUpdatingShadow) {
      return
    }
    setIsUpdatingShadow(true)
    try {
      const hasRealBg = Boolean(selectedImage.backgroundLayerSrc)
      const subjectFile = hasRealBg
        ? (uploads.find((u) => u.id === activeHistoryKey)?.file ??
          activePreviewUpload?.file ??
          selectedUploads[0]?.file)
        : undefined
      const origRefSrc = subjectFile ? await blobToDataUrl(subjectFile) : undefined
      const regen = await generateSubjectShadowLayer(
        selectedImage.subjectLayerSrc,
        bgSrc,
        hasRealBg ? undefined : { ...DEFAULT_SHADOW_SETTINGS, autoFit: false },
        origRefSrc
      )
      const finalSettings: ShadowSettings = {
        ...regen.shadowSettings,
        anchorOffsetX: regen.shadowSettings.offsetX ?? 0,
        anchorOffsetY: regen.shadowSettings.offsetY ?? 0,
      }
      setLiveShadow(null)
      let compositedSrc = selectedImage.src
      if (hasRealBg) {
        try {
          compositedSrc = await compositeLayeredResult({
            backgroundSrc: selectedImage.backgroundLayerSrc!,
            subjectSrc: selectedImage.subjectLayerSrc,
            shadowSrc: regen.shadowLayerSrc,
            shadowOpacity: finalSettings.opacity,
            shadowEnabled: finalSettings.enabled,
            subjectEnabled: selectedImage.subjectEnabled !== false,
            backgroundEnabled: selectedImage.backgroundEnabled !== false,
            shadowOffsetX: finalSettings.offsetX ?? 0,
            shadowOffsetY: finalSettings.offsetY ?? 0,
            subjectOffsetX: activeSubjectOffset.x,
            subjectOffsetY: activeSubjectOffset.y,
            extraLayers: selectedImage.extraLayers,
            layerOrder: selectedImage.layerOrder,
          })
        } catch {
          // keep existing src if composite fails
        }
      }
      updateSelectedImageLayersState(() => ({
        src: compositedSrc,
        shadowLayerSrc: regen.shadowLayerSrc,
        shadowSettings: finalSettings,
        shadowEditedManually: false,
        shadowUnblurredSrc: undefined,
        shadowOriginalSrc: regen.shadowLayerSrc,
      }))
      toast.success("Shadow added!")
    } finally {
      setIsUpdatingShadow(false)
    }
  }

  async function handleResetShadow() {
    const bgSrc = getEffectiveBackgroundSrcForShadow()
    if (!bgSrc || !selectedImage?.subjectLayerSrc || !result) {
      return
    }
    const preserveEdited = Boolean(selectedImage.shadowEditedManually)
    if (!preserveEdited && !selectedImage.shadowOriginalSrc) {
      await handleUpdateShadowSettings(
        { ...DEFAULT_SHADOW_SETTINGS, enabled: true, autoFit: true },
        { regenerateTexture: true }
      )
      return
    }
    const restoredSrc = preserveEdited
      ? (selectedImage.shadowUnblurredSrc ??
        selectedImage.shadowLayerSrc ??
        selectedImage.shadowOriginalSrc)
      : selectedImage.shadowOriginalSrc
    if (!restoredSrc) return
    const anchorX = selectedImage.shadowSettings?.anchorOffsetX ?? 0
    const anchorY = selectedImage.shadowSettings?.anchorOffsetY ?? 0
    const nextSettings: ShadowSettings = {
      ...(selectedImage.shadowSettings ?? DEFAULT_SHADOW_SETTINGS),
      enabled: true,
      opacity: 100,
      offsetX: anchorX,
      offsetY: anchorY,
      widthPct: 100,
      blur: 18,
    }
    setLiveShadow(null)
    let compositedSrc = selectedImage.src
    if (selectedImage.backgroundLayerSrc) {
      try {
        compositedSrc = await compositeLayeredResult({
          backgroundSrc: selectedImage.backgroundLayerSrc,
          subjectSrc: selectedImage.subjectLayerSrc,
          shadowSrc: restoredSrc,
          shadowOpacity: nextSettings.opacity,
          shadowEnabled: nextSettings.enabled,
          subjectEnabled: selectedImage.subjectEnabled !== false,
          backgroundEnabled: selectedImage.backgroundEnabled !== false,
          shadowOffsetX: anchorX,
          shadowOffsetY: anchorY,
          subjectOffsetX: activeSubjectOffset.x,
          subjectOffsetY: activeSubjectOffset.y,
          extraLayers: selectedImage.extraLayers,
          layerOrder: selectedImage.layerOrder,
        })
      } catch {
        // keep existing src if composite fails
      }
    }
    updateSelectedImageLayersState(() => ({
      src: compositedSrc,
      shadowLayerSrc: restoredSrc,
      shadowSettings: nextSettings,
      shadowEditedManually: preserveEdited,
      shadowUnblurredSrc: preserveEdited ? selectedImage.shadowUnblurredSrc : undefined,
    }))
  }

  async function handleUpdateShadowSettings(
    patch: Partial<ShadowSettings>,
    options: { regenerateTexture?: boolean; bakeComposite?: boolean } = {}
  ) {
    const bgSrc = getEffectiveBackgroundSrcForShadow()
    if (!bgSrc || !selectedImage?.subjectLayerSrc || !result) {
      return
    }
    const { regenerateTexture = false, bakeComposite = false } = options
    const subjectSrc = selectedImage.subjectLayerSrc
    const baseSettings =
      liveShadow && liveShadow.subjectSrc === subjectSrc
        ? liveShadow.settings
        : (selectedImage.shadowSettings ?? DEFAULT_SHADOW_SETTINGS)
    const nextSettings: ShadowSettings = { ...baseSettings, ...patch }

    // 1. Live drag: zero history mutation, zero IndexedDB write, zero 26MP encode.
    if (!regenerateTexture && !bakeComposite) {
      const geomChanged =
        patch.directionDeg !== undefined ||
        patch.wallReach !== undefined ||
        patch.depth !== undefined ||
        patch.widthPct !== undefined ||
        patch.blur !== undefined
      setLiveShadow((prev) => ({
        subjectSrc,
        settings: nextSettings,
        previewSrc: prev && prev.subjectSrc === subjectSrc ? prev.previewSrc : undefined,
      }))
      if (selectedImage.shadowEditedManually) {
        if (geomChanged) {
          const baseSrc = selectedImage.shadowUnblurredSrc ?? selectedImage.shadowLayerSrc
          const origSettings = selectedImage.shadowSettings ?? DEFAULT_SHADOW_SETTINGS
          if (baseSrc) {
            void runLiveManualShadow({
              subjectSrc,
              baseSrc,
              nextSettings,
              origSettings,
            })
          }
        }
        return
      }
      if (geomChanged) {
        if (hasCastShadowCache(subjectSrc)) {
          void runLiveShadow({
            subjectSrc,
            settings: nextSettings,
            historyKey: activeHistoryKey,
            imageIndex: selectedImageIndex,
          })
        } else if (selectedImage.backgroundLayerSrc && !shadowLiveBusyRef.current) {
          shadowLiveBusyRef.current = true
          void generateSubjectShadowLayer(subjectSrc, selectedImage.backgroundLayerSrc, {
            ...nextSettings,
            autoFit: false,
          })
            .then((res) => {
              setLiveShadow((prev) =>
                prev && prev.subjectSrc === subjectSrc
                  ? { ...prev, previewSrc: res.shadowLayerSrc }
                  : prev
              )
            })
            .catch(() => {})
            .finally(() => {
              shadowLiveBusyRef.current = false
            })
        }
      }
      return
    }

    // 2. Slider release: fast local shadow commit + quiet debounced background bake (no UI spinner).
    if (!regenerateTexture && bakeComposite) {
      const geomChanged =
        patch.directionDeg !== undefined ||
        patch.wallReach !== undefined ||
        patch.depth !== undefined ||
        patch.widthPct !== undefined ||
        patch.blur !== undefined
      let nextShadowSrc =
        (liveShadow && liveShadow.subjectSrc === subjectSrc && liveShadow.previewSrc) ||
        selectedImage.shadowLayerSrc
      if (selectedImage.shadowEditedManually) {
        if (geomChanged) {
          const baseSrc = selectedImage.shadowUnblurredSrc ?? selectedImage.shadowLayerSrc
          const origSettings = selectedImage.shadowSettings ?? DEFAULT_SHADOW_SETTINGS
          if (baseSrc) {
            nextShadowSrc =
              (await renderBlurredShadowDataUrl(baseSrc, nextSettings.blur, "full", {
                skewDeg: (nextSettings.directionDeg ?? 0) - (origSettings.directionDeg ?? 0),
                scaleX: (nextSettings.widthPct ?? 100) / Math.max(1, origSettings.widthPct ?? 100),
                scaleY: (nextSettings.depth ?? 0.36) / Math.max(0.05, origSettings.depth ?? 0.36),
              })) ?? nextShadowSrc
          }
        }
      } else if (geomChanged && hasCastShadowCache(subjectSrc)) {
        nextShadowSrc =
          (await renderCastShadowFast(subjectSrc, nextSettings, "full")) ?? nextShadowSrc
      }
      setLiveShadow(null)
      setHistoryByRefId((current) => {
        const entry = current[activeHistoryKey]
        if (!entry) return current
        const active = entry.items[entry.index]
        if (!active || !active.images[selectedImageIndex]) return current
        const nextImages = [...active.images]
        nextImages[selectedImageIndex] = {
          ...nextImages[selectedImageIndex],
          shadowLayerSrc: nextShadowSrc,
          shadowSettings: nextSettings,
        }
        const kept = entry.items.slice(0, entry.index + 1)
        const items = [...kept, { ...active, images: nextImages }].slice(-12)
        return { ...current, [activeHistoryKey]: { items, index: items.length - 1 } }
      })
      if (selectedImage.backgroundLayerSrc && nextShadowSrc) {
        scheduleQuietShadowBake(
          activeHistoryKey,
          selectedImageIndex,
          selectedImage.backgroundLayerSrc,
          subjectSrc,
          nextShadowSrc,
          nextSettings,
          activeSubjectOffset
        )
      }
      return
    }

    // 3. Explicit Auto-Match Original Shadow button (shows Matching... only here).
    if (isUpdatingShadow) return
    setIsUpdatingShadow(true)
    try {
      const hasRealBg = Boolean(selectedImage.backgroundLayerSrc)
      const subjectFile = hasRealBg
        ? (uploads.find((u) => u.id === activeHistoryKey)?.file ??
          activePreviewUpload?.file ??
          selectedUploads[0]?.file)
        : undefined
      const origRefSrc = subjectFile ? await blobToDataUrl(subjectFile) : undefined
      const regen = await generateSubjectShadowLayer(
        subjectSrc,
        bgSrc,
        hasRealBg ? nextSettings : { ...nextSettings, autoFit: false },
        origRefSrc
      )
      const finalSettings: ShadowSettings = {
        ...nextSettings,
        ...regen.shadowSettings,
        anchorOffsetX: regen.shadowSettings.offsetX ?? nextSettings.offsetX ?? 0,
        anchorOffsetY: regen.shadowSettings.offsetY ?? nextSettings.offsetY ?? 0,
      }
      setLiveShadow(null)
      setHistoryByRefId((current) => {
        const entry = current[activeHistoryKey]
        if (!entry) return current
        const active = entry.items[entry.index]
        if (!active || !active.images[selectedImageIndex]) return current
        const nextImages = [...active.images]
        nextImages[selectedImageIndex] = {
          ...nextImages[selectedImageIndex],
          shadowLayerSrc: regen.shadowLayerSrc,
          shadowSettings: finalSettings,
          shadowEditedManually: false,
          shadowUnblurredSrc: undefined,
          shadowOriginalSrc: regen.shadowLayerSrc,
        }
        const kept = entry.items.slice(0, entry.index + 1)
        const items = [...kept, { ...active, images: nextImages }].slice(-12)
        return { ...current, [activeHistoryKey]: { items, index: items.length - 1 } }
      })
      if (selectedImage.backgroundLayerSrc) {
        scheduleQuietShadowBake(
          activeHistoryKey,
          selectedImageIndex,
          selectedImage.backgroundLayerSrc,
          subjectSrc,
          regen.shadowLayerSrc,
          finalSettings,
          activeSubjectOffset
        )
      }
    } finally {
      setIsUpdatingShadow(false)
    }
  }

  function handleUpdateBackgroundOffset(
    patch: Partial<{ x: number; y: number }>,
    commit = false
  ) {
    if (!selectedImage?.backgroundLayerSrc || !result) return
    const bgSrc = selectedImage.backgroundLayerSrc
    const base =
      liveBackgroundOffset && liveBackgroundOffset.backgroundSrc === bgSrc
        ? { x: liveBackgroundOffset.x, y: liveBackgroundOffset.y }
        : (selectedImage.backgroundOffset ?? { x: 0, y: 0 })
    const nextOffset = {
      x: patch.x ?? base.x,
      y: patch.y ?? base.y,
    }
    if (!commit) {
      setLiveBackgroundOffset({ backgroundSrc: bgSrc, ...nextOffset })
      return
    }
    setLiveBackgroundOffset(null)
    setHistoryByRefId((current) => {
      const entry = current[activeHistoryKey]
      if (!entry) return current
      const active = entry.items[entry.index]
      if (!active || !active.images[selectedImageIndex]) return current
      const nextImages = [...active.images]
      nextImages[selectedImageIndex] = {
        ...nextImages[selectedImageIndex],
        backgroundOffset: nextOffset,
      }
      const kept = entry.items.slice(0, entry.index + 1)
      const items = [...kept, { ...active, images: nextImages }].slice(-12)
      return { ...current, [activeHistoryKey]: { items, index: items.length - 1 } }
    })
  }

  function handleUpdateSubjectOffset(
    patch: Partial<{ x: number; y: number }>,
    commit = false
  ) {
    if (
      !(selectedImage?.backgroundLayerSrc || result?.model === "ben2-cutout") ||
      !selectedImage?.subjectLayerSrc ||
      !result
    ) {
      return
    }
    const subjectSrc = selectedImage.subjectLayerSrc
    const bgSrc = selectedImage.backgroundLayerSrc
    const base =
      liveSubjectOffset && liveSubjectOffset.subjectSrc === subjectSrc
        ? { x: liveSubjectOffset.x, y: liveSubjectOffset.y }
        : (selectedImage.subjectOffset ?? { x: 0, y: 0 })
    const nextOffset = {
      x: patch.x ?? base.x,
      y: patch.y ?? base.y,
    }

    if (!commit) {
      setLiveSubjectOffset({ subjectSrc, ...nextOffset })
      return
    }

    setLiveSubjectOffset(null)
    setHistoryByRefId((current) => {
      const entry = current[activeHistoryKey]
      if (!entry) return current
      const active = entry.items[entry.index]
      if (!active || !active.images[selectedImageIndex]) return current
      const nextImages = [...active.images]
      nextImages[selectedImageIndex] = {
        ...nextImages[selectedImageIndex],
        subjectOffset: nextOffset,
      }
      const kept = entry.items.slice(0, entry.index + 1)
      const items = [...kept, { ...active, images: nextImages }].slice(-12)
      return { ...current, [activeHistoryKey]: { items, index: items.length - 1 } }
    })
    if (bgSrc) {
      scheduleQuietShadowBake(
        activeHistoryKey,
        selectedImageIndex,
        bgSrc,
        subjectSrc,
        selectedImage.shadowLayerSrc,
        activeShadowSettings,
        nextOffset
      )
    }
  }

  async function handleExtractStyleToPrompt() {
    if (styleUploads.length === 0 || isExtractingStyle) return
    setIsExtractingStyle(true)
    const toastId = toast.loading("Extracting style prompt from attachment...")
    try {
      const compactFiles: File[] = []
      for (const item of styleUploads) {
        compactFiles.push(await compressStyleReferenceFile(item.file, 512))
      }

      let data: {
        description?: string
        cached?: boolean
        usage?: { prompt_tokens?: number; completion_tokens?: number }
        error?: string
      }
      const tauriRes = await tauriProxyOpenAiDescribeStyle({
        apiKey: apiKey.trim(),
        endpoint: endpoint.trim(),
        images: compactFiles,
      })
      if (tauriRes) {
        data = tauriRes
      } else {
        const formData = new FormData()
        formData.append("locale", locale)
        if (apiKey.trim()) formData.append("apiKey", apiKey.trim())
        if (endpoint.trim()) formData.append("endpoint", endpoint.trim())
        for (const compactStyle of compactFiles) {
          formData.append("styleImages", compactStyle, compactStyle.name)
        }
        const res = await fetch("/api/describe-style", {
          method: "POST",
          body: formData,
        })
        data = (await res.json().catch(() => ({}))) as typeof data
        if (!res.ok) {
          throw new Error(data.error || "Failed to extract style prompt.")
        }
      }
      if (!data.description) {
        throw new Error(data.error || "Failed to extract style prompt.")
      }
      setCustomPrompt(
        `Keep the people, pose, outfit, camera framing, and original architectural structure (walls, pillars, floor) unchanged. Apply this exact visual style, lighting, and permanent fixture design (adapt movable props naturally to open floor space, ignore any people in the description): ${data.description}`
      )
      for (const item of styleUploads) {
        URL.revokeObjectURL(item.url)
      }
      setStyleUploads([])
      let costNote = "-"
      if (!data.cached && data.usage) {
        const inTok = data.usage.prompt_tokens ?? 0
        const outTok = data.usage.completion_tokens ?? 0
        const usd = (inTok * 2.5 + outTok * 10) / 1_000_000
        const idr = Math.round(usd * 16_000)
        costNote = `~$${usd.toFixed(4)} (Rp ${idr.toLocaleString("id-ID")})`
      }
      toast.success(`Style prompt extracted — cost: ${costNote}`, { id: toastId })
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to extract style prompt.",
        { id: toastId }
      )
    } finally {
      setIsExtractingStyle(false)
    }
  }

  async function handleRegionEdit({
    action,
    mask,
    prompt: editPrompt,
    referenceFiles,
    targetLayer,
    saveAsNewLayer,
  }: {
    action: RegionEditAction
    mask: Blob
    prompt: string
    referenceFiles?: File[]
    targetLayer?: string
    saveAsNewLayer?: boolean
  }) {
    const target = regionEditorTarget

    if (!target) {
      throw new Error(getRegionEditCopy(locale).failed)
    }

    const expandedEditPrompt = expandSlashCommands(editPrompt).prompt

    const prevLayeredImg = target.image as StudioResponse["images"][number]
    const hasExistingLayers = Boolean(
      prevLayeredImg.backgroundLayerSrc && prevLayeredImg.subjectLayerSrc
    )
    const resolvedTarget =
      targetLayer ??
      (hasExistingLayers
        ? "background"
        : prevLayeredImg.subjectLayerSrc
          ? "subject"
          : "all")

    const resolveTargetBaseSrc = (): string => {
      if (resolvedTarget === "background" && prevLayeredImg.backgroundLayerSrc) {
        return prevLayeredImg.backgroundLayerSrc
      }
      if (resolvedTarget === "subject" && prevLayeredImg.subjectLayerSrc) {
        return prevLayeredImg.subjectLayerSrc
      }
      if (resolvedTarget === "shadow" && prevLayeredImg.shadowLayerSrc) {
        return prevLayeredImg.shadowLayerSrc
      }
      if (resolvedTarget.startsWith("extra:")) {
        const extraId = resolvedTarget.slice("extra:".length)
        const found = prevLayeredImg.extraLayers?.find((l) => l.id === extraId)
        if (found?.src) return found.src
      }
      return target.image.src
    }

    // Only a crop around the lasso goes to the model (plus the whole photo, reduced, as a scene
    // reference); the result is tone matched and placed through the feathered selection.
    const session = await createFillSession({
      action,
      baseSrc: resolveTargetBaseSrc(),
      maskBlob: mask,
      prompt: expandedEditPrompt,
      referenceFiles,
    })

    let payload: {
      endpoint?: string
      error?: string
      images?: GeneratedImage[]
      size?: string
      usage?: ImageUsage
    }
    let regionSrc: string

    try {
      if (isTauriRuntime()) {
        const tauriImages: File[] = [session.files.image]
        if (session.files.scene) tauriImages.push(session.files.scene)
        for (const refFile of session.files.references) tauriImages.push(refFile)
        const tauriRes = await tauriProxyOpenAiImages({
          apiKey: apiKey.trim(),
          endpoint: endpoint.trim(),
          model,
          prompt: session.prompt,
          quality,
          size: session.size,
          background: "auto",
          outputFormat: "png",
          imageCount: 1,
          images: tauriImages,
          mask: session.files.mask,
        })
        if (!tauriRes?.images?.length) {
          throw new Error(t(locale, "noImageInPayload"))
        }
        payload = { endpoint: tauriRes.endpoint, images: tauriRes.images }
      } else {
        const formData = new FormData()

        formData.append("apiKey", apiKey.trim())
        formData.append("background", "auto")
        formData.append("endpoint", endpoint.trim())
        formData.append("imageCount", "1")
        formData.append("locale", locale)
        formData.append("mask", session.files.mask, session.files.mask.name)
        formData.append("model", model)
        formData.append("outputFormat", "png")
        formData.append("prompt", session.prompt)
        formData.append("quality", quality)
        formData.append("size", session.size)
        formData.append("images", session.files.image, session.files.image.name)
        if (session.files.scene) {
          formData.append("images", session.files.scene, session.files.scene.name)
        }
        for (const refFile of session.files.references) {
          formData.append("images", refFile, refFile.name)
        }

        const response = await fetch("/api/images", {
          method: "POST",
          body: formData,
        })
        payload = (await response.json()) as typeof payload

        if (!response.ok) {
          throw new Error(
            payload.error || t(locale, "requestFailedStatus", { status: response.status })
          )
        }
      }

      if (!payload.images?.length) {
        throw new Error(t(locale, "noImageInPayload"))
      }

      if (saveAsNewLayer) {
        const { removeBackgroundCutout } = await import("@/lib/subject-composite")
        regionSrc = await session.place(payload.images[0].src, {
          cutoutFn: (f) => removeBackgroundCutout(f, { bypassCache: true }),
        })
      } else {
        regionSrc = await session.place(payload.images[0].src)
      }
    } finally {
      session.close()
    }

    const subjectFile = activePreviewUpload?.file ?? selectedUploads[0]?.file
    let finalSrc = regionSrc
    let backgroundLayerSrc: string | undefined
    let subjectLayerSrc: string | undefined
    let rawSubjectLayerSrc = prevLayeredImg.rawSubjectLayerSrc
    let isDraft = false
    let draftReason: string | undefined
    let shadowLayerSrc = prevLayeredImg.shadowLayerSrc
    let shadowSettings = prevLayeredImg.shadowSettings
    let shadowEditedManually = prevLayeredImg.shadowEditedManually
    const subjectFit = prevLayeredImg.subjectFit
    const subjectOffset = prevLayeredImg.subjectOffset
    let extraLayers = prevLayeredImg.extraLayers
    const layerOrder = prevLayeredImg.layerOrder
    const subjectEnabled = prevLayeredImg.subjectEnabled
    const backgroundEnabled = prevLayeredImg.backgroundEnabled

    let createdExtraLayerId: string | null = null
    if (saveAsNewLayer) {
      const cleanLabel = expandedEditPrompt.trim().replace(/\s+/g, " ").slice(0, 24)
      const newExtraId = crypto.randomUUID()
      const newPlacement = resolvedTarget === "background" ? "below-subject" : "above-subject"
      const newExtra: ExtraImageLayer = {
        id: newExtraId,
        name: cleanLabel ? `Fill: ${cleanLabel}` : "Generated Layer",
        src: regionSrc,
        shadowOriginalSrc: regionSrc,
        visible: true,
        opacity: 100,
        blendMode: "normal",
        placement: newPlacement,
        offsetX: 0,
        offsetY: 0,
        scale: 100,
      }
      createdExtraLayerId = newExtraId
      extraLayers = [...(prevLayeredImg.extraLayers ?? []), newExtra]
      backgroundLayerSrc = prevLayeredImg.backgroundLayerSrc
      subjectLayerSrc = prevLayeredImg.subjectLayerSrc
      if (hasExistingLayers) {
        try {
          finalSrc = await compositeLayeredResult({
            backgroundSrc: backgroundLayerSrc!,
            subjectSrc: subjectLayerSrc!,
            shadowSrc: shadowLayerSrc,
            shadowOpacity: shadowSettings?.opacity ?? DEFAULT_SHADOW_SETTINGS.opacity,
            shadowEnabled: shadowSettings?.enabled ?? true,
            subjectEnabled: subjectEnabled !== false,
            backgroundEnabled: backgroundEnabled !== false,
            shadowOffsetX: shadowSettings?.offsetX ?? 0,
            shadowOffsetY: shadowSettings?.offsetY ?? 0,
            subjectOffsetX: subjectOffset?.x ?? 0,
            subjectOffsetY: subjectOffset?.y ?? 0,
            extraLayers,
            layerOrder,
          })
        } catch {
          finalSrc = prevLayeredImg.src
        }
      } else {
        finalSrc = prevLayeredImg.src
      }
    } else if (hasExistingLayers) {
      backgroundLayerSrc =
        resolvedTarget === "background" ? regionSrc : prevLayeredImg.backgroundLayerSrc
      subjectLayerSrc =
        resolvedTarget === "subject" ? regionSrc : prevLayeredImg.subjectLayerSrc
      if (resolvedTarget === "shadow") {
        shadowLayerSrc = regionSrc
        shadowEditedManually = true
      } else if (resolvedTarget.startsWith("extra:") && prevLayeredImg.extraLayers) {
        const extraId = resolvedTarget.slice("extra:".length)
        extraLayers = prevLayeredImg.extraLayers.map((l) =>
          l.id === extraId
            ? {
                ...l,
                src: regionSrc,
                shadowUnblurredSrc: l.kind === "shadow" ? regionSrc : l.shadowUnblurredSrc,
              }
            : l
        )
      }
      try {
        finalSrc = await compositeLayeredResult({
          backgroundSrc: backgroundLayerSrc!,
          subjectSrc: subjectLayerSrc!,
          shadowSrc: shadowLayerSrc,
          shadowOpacity: shadowSettings?.opacity ?? DEFAULT_SHADOW_SETTINGS.opacity,
          shadowEnabled: shadowSettings?.enabled ?? true,
          subjectEnabled: subjectEnabled !== false,
          backgroundEnabled: backgroundEnabled !== false,
          shadowOffsetX: shadowSettings?.offsetX ?? 0,
          shadowOffsetY: shadowSettings?.offsetY ?? 0,
          subjectOffsetX: subjectOffset?.x ?? 0,
          subjectOffsetY: subjectOffset?.y ?? 0,
          extraLayers,
          layerOrder,
        })
      } catch {
        finalSrc = regionSrc
      }
    } else if (prevLayeredImg.subjectLayerSrc) {
      if (resolvedTarget === "subject") {
        subjectLayerSrc = regionSrc
        finalSrc = regionSrc
      } else if (resolvedTarget.startsWith("extra:") && prevLayeredImg.extraLayers) {
        const extraId = resolvedTarget.slice("extra:".length)
        extraLayers = prevLayeredImg.extraLayers.map((l) =>
          l.id === extraId ? { ...l, src: regionSrc } : l
        )
        subjectLayerSrc = prevLayeredImg.subjectLayerSrc
        finalSrc = prevLayeredImg.src
      }
    } else if (preserveOriginalSubject && subjectFile) {
      try {
        backgroundLayerSrc = finalSrc
        rawSubjectLayerSrc = await cutoutOriginalSubjectDataUrl(subjectFile)
        const harmonized = await harmonizeSubjectWithBackground(
          rawSubjectLayerSrc,
          backgroundLayerSrc,
          0.55
        )
        finalSrc = harmonized.compositedSrc
        subjectLayerSrc = harmonized.subjectLayerSrc
      } catch (err) {
        isDraft = true
        draftReason = err instanceof Error ? err.message : "Subject composite failed."
        logAppEvent({ level: "error", source: "Subject Composite", message: draftReason })
        toast.error(`Saved as Draft — ${draftReason}`)
        subjectLayerSrc = undefined
        shadowLayerSrc = undefined
        shadowSettings = undefined
      }
    }

    const editedResponse: StudioResponse = {
        endpoint: payload.endpoint || endpoint,
        generation: (result?.generation ?? 0) + 1,
        images: [
          {
            ...payload.images[0],
            src: finalSrc,
            backgroundLayerSrc,
            subjectLayerSrc,
            rawSubjectLayerSrc,
            shadowLayerSrc,
            shadowSettings,
            shadowEditedManually,
            subjectFit,
            subjectOffset,
            isDraft,
            draftReason,
          extraLayers,
          layerOrder,
          subjectEnabled,
          backgroundEnabled,
        },
      ],
      model,
      outputFormat: "png",
      prompt: editPrompt,
      quality,
      requestedCount: 1,
      size: payload.size || "auto",
      usage: payload.usage,
    }
    const matchedHistoryKey =
      Object.entries(resultsByRefId).find(([, entry]) =>
        entry.images.some((image) => image.src === target.image.src)
      )?.[0] ?? activeHistoryKey

    const compactedEdited = await compactDataUrlsToBlobUrls(editedResponse)
    setHistoryByRefId((current) => {
      const entry = current[matchedHistoryKey]
      const kept = entry ? entry.items.slice(0, entry.index + 1) : []
      const items = [...kept, compactedEdited].slice(-12)
      return { ...current, [matchedHistoryKey]: { items, index: items.length - 1 } }
    })
    const targetPosition = displayReferencePreviews.findIndex(
      (item) => item.id === matchedHistoryKey
    )
    setSelectedImageIndex(targetPosition >= 0 ? targetPosition : 0)
    setCanvasViewMode("result")
    if (createdExtraLayerId) {
      setAdjustLayer(`extra:${createdExtraLayerId}`)
    }
    toast.success(
      saveAsNewLayer ? "Object added as New Layer!" : getRegionEditCopy(locale).success
    )
  }

  return (
    <div
      data-locale={locale}
      translate="no"
      className={cn("notranslate studio-shell flex min-h-screen flex-col text-foreground lg:h-screen lg:overflow-hidden", isCjk && "studio-cjk")}
    >
      <svg aria-hidden="true" className="pointer-events-none absolute size-0 overflow-hidden">
        <defs>
          {(
            [
              ["fci-temp-all", layerAdjustments.all.warmth],
              ["fci-temp-subject", layerAdjustments.subject.warmth],
              ["fci-temp-background", layerAdjustments.background.warmth],
            ] as const
          ).map(([id, warmth]) => {
            const [r, g, b] = getTemperatureGains(warmth)
            return (
              <filter key={id} id={id} colorInterpolationFilters="sRGB">
                <feColorMatrix
                  type="matrix"
                  values={`${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`}
                />
              </filter>
            )
          })}
          {[
            { id: "fci-hl-all", highlights: layerAdjustments.all.highlights },
            { id: "fci-hl-subject", highlights: layerAdjustments.subject.highlights },
            { id: "fci-hl-background", highlights: layerAdjustments.background.highlights },
            ...activeExtraLayers
              .filter((l) => (l.highlights ?? 0) !== 0)
              .map((l) => ({ id: `fci-hl-extra-${l.id}`, highlights: l.highlights ?? 0 })),
          ].map(({ id, highlights }) => {
            const table = buildHighlightTableValues(highlights)
            return (
              <filter key={id} id={id} colorInterpolationFilters="sRGB">
                <feComponentTransfer>
                  <feFuncR type="table" tableValues={table} />
                  <feFuncG type="table" tableValues={table} />
                  <feFuncB type="table" tableValues={table} />
                </feComponentTransfer>
              </filter>
            )
          })}
        </defs>
      </svg>
      <header className="studio-header-surface sticky top-0 z-30 border-b backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1840px] items-center justify-between gap-3 px-4 py-3 sm:gap-5 sm:px-6">
          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              alt="FCI Studio"
              className="h-8 w-8 shrink-0 rounded-md object-contain"
              height={32}
              src="/fci-logo.png"
              width={32}
            />
            <span className="text-base font-bold tracking-tight text-foreground sm:text-lg">
              FCI <span className="font-normal text-muted-foreground">Studio</span>
            </span>
            <span className="rounded-full border bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
              v{packageJson.version}
            </span>
            <ChangelogButton />
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <SystemMonitorBadge />
            <UpdateButton />
            <LogButton />
            <Select
              items={LOCALE_OPTIONS}
              value={locale}
              onValueChange={(value) => {
                const next = resolveLocale(value)
                const currentPresetIndex = customPrompt ? promptPresets.indexOf(customPrompt) : selectedPromptPresetIndex

                if (currentPresetIndex !== -1) {
                  setSelectedPromptPresetIndex(currentPresetIndex)
                  setCustomPrompt(null)
                }

                setLocaleOverride(next)
              }}
            >
              <SelectTrigger
                aria-label={text.localeSwitchAria}
                className="h-10 w-14 rounded-md bg-muted/40 px-2 text-xs font-semibold shadow-sm sm:w-[154px] sm:px-3"
              >
                <LanguagesIcon data-icon="inline-start" />
                <SelectValue className="hidden sm:flex" placeholder={text.localeLabel}>
                  {selectedLocale.nativeLabel}
                </SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} className="min-w-[190px]">
                <SelectGroup>
                  {LOCALE_OPTIONS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      <span className="flex items-baseline justify-between gap-4">
                        <span>{item.nativeLabel}</span>
                        <span className="text-xs text-muted-foreground">{item.value}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={text.sectionConnectionTitle}
                aria-expanded={isConnectionOpen}
                aria-haspopup="dialog"
                title={text.sectionConnectionTitle}
                className="h-10 w-10 rounded-md bg-muted/40 shadow-sm"
                onClick={() => setIsConnectionOpen((open) => !open)}
              >
                <SettingsIcon className="size-4" />
              </Button>
              {isConnectionOpen ? (
                <>
                  <div
                    aria-hidden="true"
                    className="fixed inset-0 z-30"
                    onClick={() => setIsConnectionOpen(false)}
                  />
                  <div
                    role="dialog"
                    aria-label={text.sectionConnectionTitle}
                    className="studio-panel absolute top-full right-0 z-40 mt-2 max-h-[82vh] w-[min(92vw,380px)] overflow-y-auto rounded-xl border bg-background p-4 shadow-2xl"
                  >
                    <div className="mb-3 flex items-center justify-between gap-3 border-b pb-2.5">
                      <div className="flex items-center gap-2">
                        <SettingsIcon className="size-4 text-muted-foreground" />
                        <h2 className="text-sm font-semibold tracking-tight text-foreground">
                          {text.sectionConnectionTitle}
                        </h2>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {text.sectionConnectionHint}
                        </span>
                        <button
                          type="button"
                          aria-label="Close"
                          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                          onClick={() => setIsConnectionOpen(false)}
                        >
                          <XIcon className="size-4" />
                        </button>
                      </div>
                    </div>

                    <FieldGroup>
                      <Field>
                        <FieldLabel className="text-xs font-semibold text-muted-foreground">
                          {text.model}
                        </FieldLabel>
                        <Select
                          items={modelItems}
                          value={model}
                          onValueChange={(value) => setModel(selectValue(value, "gpt-image-2"))}
                        >
                          <SelectTrigger className="studio-control w-full rounded-md">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {modelItems.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                  {item.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>

                      <Field>
                        <FieldLabel
                          htmlFor="endpoint"
                          className="text-xs font-semibold text-muted-foreground"
                        >
                          {text.baseUrl}
                        </FieldLabel>
                        <Input
                          id="endpoint"
                          className="studio-control rounded-md font-mono text-xs focus-visible:border-primary focus-visible:ring-primary/20"
                          value={endpoint}
                          onChange={(event) => setEndpoint(event.target.value)}
                        />
                        <FieldDescription className="text-xs">
                          {text.baseUrlDescription}
                        </FieldDescription>
                      </Field>

                      <Field>
                        <FieldLabel
                          htmlFor="api-key"
                          className="text-xs font-semibold text-muted-foreground"
                        >
                          {text.apiKey}
                        </FieldLabel>
                        <div className="relative">
                          <input
                            id="api-key"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="sk-..."
                            type={isApiKeyVisible ? "text" : "password"}
                            className="studio-control h-11 w-full min-w-0 rounded-md border px-3 py-1 pr-11 font-mono text-xs transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/20"
                            value={apiKey}
                            onChange={(event) => setApiKey(event.target.value)}
                          />
                          <button
                            type="button"
                            aria-controls="api-key"
                            aria-label={isApiKeyVisible ? text.hideApiKey : text.showApiKey}
                            aria-pressed={isApiKeyVisible}
                            className="absolute top-1/2 right-2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => setIsApiKeyVisible((visible) => !visible)}
                          >
                            {isApiKeyVisible ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
                          </button>
                        </div>
                      </Field>

                      <Field orientation="horizontal">
                        <Switch
                          checked={rememberKey}
                          id="remember-key"
                          onCheckedChange={setRememberKey}
                        />
                        <FieldContent>
                          <FieldLabel htmlFor="remember-key" className="text-xs">
                            {text.rememberOnDevice}
                          </FieldLabel>
                          <FieldDescription className="text-xs">
                            {text.rememberDescription}
                          </FieldDescription>
                        </FieldContent>
                      </Field>
                    </FieldGroup>

                    <LanWorkerPanel />
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {!hasLoadedResultCache || !hasLoadedReferencesCache ? (
        <div className="flex flex-1 items-center justify-center">
          <LoaderCircleIcon className="size-6 animate-spin text-muted-foreground/60" />
        </div>
      ) : (
      <div className="mx-auto grid w-full max-w-[1920px] flex-1 gap-4 px-4 py-4 sm:px-5 lg:min-h-0 lg:grid-cols-[320px_minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)_340px]">
        <aside
          onDragEnter={handleReferenceDragEnter}
          onDragLeave={handleReferenceDragLeave}
          onDragOver={handleReferenceDragOver}
          onDrop={handleReferenceDrop}
          className={cn(
            "studio-panel hidden flex-col overflow-hidden rounded-lg backdrop-blur-xl transition-shadow lg:flex lg:min-h-0",
            isReferenceDropActive && "ring-1 ring-foreground/40"
          )}
        >
          <div className="studio-scroll flex flex-1 flex-col gap-4 overflow-y-auto px-3.5 py-3.5">
            <Section
              title="Photos"
              hint={uploads.length > 0 ? `${selectedUploads.length} selected · ${uploads.length}/${MAX_UPLOADS}` : `0 / ${MAX_UPLOADS}`}
            >
              <FieldGroup>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    "studio-accent-card group flex h-14 w-full cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground",
                    isReferenceDropActive && "border-foreground/40 bg-muted/50 text-foreground"
                  )}
                >
                  <span className="font-medium">Click or drop photos</span>
                  <span className="text-[11px] text-muted-foreground">{text.referenceDropHint}</span>
                </button>
                {inputUploadCount > 0 && (
                  <div className="flex flex-col gap-2">
                    {uploads.length > 1 && (
                      <div className="flex flex-col gap-1.5 text-[11px] text-muted-foreground">
                        <span>{workflow.selectHint}</span>
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedUploadIds(uploads.map((upload) => upload.id))}
                            className="rounded border bg-muted/40 px-2 py-0.5 font-medium text-foreground transition-colors hover:bg-muted"
                          >
                            {workflow.selectAll}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUploadIds([])
                              setActiveUploadId(null)
                            }}
                            className="rounded border bg-muted/40 px-2 py-0.5 font-medium transition-colors hover:bg-muted hover:text-foreground"
                          >
                            {workflow.clearSelection}
                          </button>
                          {selectedUploadIds.length > 0 && (
                            <button
                              type="button"
                              title={`Delete ${selectedUploadIds.length} selected photo(s)`}
                              onClick={() => {
                                const selectedSet = new Set(selectedUploadIds)
                                const hasSelectedResult = selectedUploadIds.some((id) =>
                                  Boolean(resultsByRefId[id]?.images?.length)
                                )
                                const doDelete = () => {
                                  setUploads((current) =>
                                    current.filter((upload) => !selectedSet.has(upload.id))
                                  )
                                  setSelectedUploadIds([])
                                  setActiveUploadId((current) =>
                                    current && selectedSet.has(current) ? null : current
                                  )
                                }
                                if (!hasSelectedResult) {
                                  doDelete()
                                  return
                                }
                                toast(
                                  `Delete ${selectedUploadIds.length} selected photo${selectedUploadIds.length > 1 ? "s" : ""}?`,
                                  {
                                    description: "Some selected photos have generated results.",
                                    duration: Infinity,
                                    action: {
                                      label: "Delete",
                                      onClick: doDelete,
                                    },
                                    cancel: {
                                      label: "Cancel",
                                      onClick: () => {},
                                    },
                                  }
                                )
                              }}
                              className="ml-auto rounded border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-medium text-destructive transition-colors hover:bg-destructive/20"
                            >
                              Delete ({selectedUploadIds.length})
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-col gap-1.5">
                      {uploads.map((upload) => {
                        const isSelected = selectedUploadIds.includes(upload.id)
                        const isActivePreview = activePreviewUpload?.id === upload.id
                        const hasResult = Boolean(resultsByRefId[upload.id]?.images?.length)

                        return (
                          <div
                            key={upload.id}
                            className={cn(
                              "flex items-center gap-2 rounded-md border px-2 py-1.5 transition-colors",
                              isActivePreview
                                ? "border-primary bg-primary/5"
                                : "border-border bg-muted/20 opacity-80 hover:opacity-100"
                            )}
                          >
                            <button
                              type="button"
                              aria-label={`Centang batch ${upload.file.name}`}
                              aria-pressed={isSelected}
                              onClick={() => toggleUploadSelection(upload.id)}
                              className={cn(
                                "inline-flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                                isSelected
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-muted-foreground/40 bg-background/60 text-transparent hover:border-foreground"
                              )}
                            >
                              <CheckIcon className="size-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Select ${upload.file.name}`}
                              aria-pressed={isSelected}
                              onClick={() => {
                                setActiveUploadId(upload.id)
                                setSelectedUploadIds((current) =>
                                  current.length > 1 ? current : [upload.id]
                                )
                                setStartFresh(false)
                                resetCanvasZoom()
                                setCanvasViewMode((current) => {
                                  if (current === "compare") {
                                    return "compare"
                                  }
                                  return resultsByRefId[upload.id]?.images?.length ? "result" : "original"
                                })
                              }}
                              className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left outline-none"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                {hasResult && (
                                  <span
                                    title="Sudah di-generate"
                                    className="size-1.5 shrink-0 rounded-full bg-emerald-500"
                                  />
                                )}
                                <span className="truncate text-xs font-medium text-foreground">
                                  {upload.file.name}
                                </span>
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label={t(locale, "removeReferenceAria", { name: upload.file.name })}
                              onClick={() => {
                                if (!hasResult) {
                                  removeUpload(upload.id)
                                  return
                                }
                                toast(`Remove "${upload.file.name}"?`, {
                                  description: "This photo has generated results.",
                                  duration: Infinity,
                                  action: {
                                    label: "Remove",
                                    onClick: () => removeUpload(upload.id),
                                  },
                                  cancel: {
                                    label: "Cancel",
                                    onClick: () => {},
                                  },
                                })
                              }}
                              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                            >
                              <XIcon className="size-3" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </FieldGroup>
            </Section>
          </div>
        </aside>

        <form
          onSubmit={handleSubmit}
          className="studio-panel relative flex flex-col overflow-hidden rounded-lg backdrop-blur-xl lg:order-3 lg:min-h-0"
        >
          <div className="hidden shrink-0 gap-1 border-b px-4 py-2.5 lg:flex">
            {(
              [
                { id: "prompt", label: "Prompt" },
                { id: "adjust", label: "Adjust" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRightPanelTab(tab.id)}
                className={cn(
                  "flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  rightPanelTab === tab.id
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-muted/40 text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 gap-1 border-b px-4 py-2.5 lg:hidden">
            {(
              [
                { id: "photos", label: uploads.length > 0 ? `Photos · ${uploads.length}` : "Photos" },
                { id: "settings", label: "Settings" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSidebarTab(tab.id)}
                className={cn(
                  "flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  sidebarTab === tab.id
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-muted/40 text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="studio-scroll flex flex-col gap-5 overflow-y-auto px-4 py-4">
            <div
              className={cn(
                "flex-col gap-5 transition-opacity",
                rightPanelTab === "adjust"
                  ? "hidden"
                  : sidebarTab !== "settings"
                    ? "hidden lg:flex"
                    : "flex",
                croppingOnly && "pointer-events-none opacity-30 select-none"
              )}
              aria-disabled={croppingOnly || undefined}
            >
            <Section title={text.sectionPromptTitle} hint={text.sectionPromptHint}>
              <FieldGroup>
                <Field>
                  <SlashPromptTextarea
                    id="prompt"
                    className="studio-control min-h-48 resize-y rounded-md p-4 pb-12 text-sm leading-6 placeholder:text-muted-foreground/65"
                    placeholder={text.promptPlaceholder}
                    value={prompt}
                    onValueChange={updatePrompt}
                    overlayBottomRight={
                      <button
                        type="button"
                        onClick={() => {
                          setIsSavingPreset((open) => !open)
                          setNewPresetName("")
                        }}
                        className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-md border bg-background/85 px-2.5 py-1 text-[11px] font-medium text-foreground shadow-sm backdrop-blur transition-colors hover:bg-muted"
                      >
                        <BookmarkPlusIcon className="size-3" />
                        Save to preset
                      </button>
                    }
                  />
                </Field>
                <div className="grid grid-cols-2 gap-1.5">
                  {promptPresets.map((preset, index) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setSelectedPromptPresetIndex(index)
                        setCustomPrompt(null)
                      }}
                      className="inline-flex h-9 w-full min-w-0 items-center gap-1.5 rounded-md border bg-muted/40 px-2 text-left text-[10.5px] leading-tight font-medium text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <WandSparklesIcon className="size-3 shrink-0" />
                      <span className="line-clamp-2 break-words">
                        {["Street Photography", "Vintage Cozy", "Clean Editorial", "Match Attachment"][index] ??
                          t(locale, "presetLabel", { index: index + 1 })}
                      </span>
                    </button>
                  ))}
                  {customPresets.map((item) => (
                    <div
                      key={item.id}
                      className="inline-flex h-9 w-full min-w-0 items-stretch rounded-md border bg-muted/40 text-[10.5px] leading-tight font-medium text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <button
                        type="button"
                        onClick={() => setCustomPrompt(item.prompt)}
                        className="inline-flex min-w-0 flex-1 items-center gap-1.5 px-2 text-left"
                      >
                        <WandSparklesIcon className="size-3 shrink-0" />
                        <span className="line-clamp-2 break-words">{item.name}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => setConfirmDeletePreset({ id: item.id, name: item.name })}
                        className="inline-flex shrink-0 items-center border-l px-1.5 text-muted-foreground transition-colors hover:text-foreground"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
                {isSavingPreset && (
                  <div className="flex items-center gap-1.5">
                    <Input
                      autoFocus
                      placeholder="Preset name..."
                      value={newPresetName}
                      onChange={(event) => setNewPresetName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault()
                          const trimmedName = newPresetName.trim()
                          const trimmedPrompt = prompt.trim()
                          if (!trimmedName || !trimmedPrompt) {
                            return
                          }
                          setCustomPresets((current) => [
                            ...current,
                            { id: crypto.randomUUID(), name: trimmedName, prompt: trimmedPrompt },
                          ])
                          setIsSavingPreset(false)
                          setNewPresetName("")
                          toast.success(`Preset "${trimmedName}" saved`)
                        } else if (event.key === "Escape") {
                          setIsSavingPreset(false)
                          setNewPresetName("")
                        }
                      }}
                      className="studio-control h-8 flex-1 rounded-md text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 rounded-md px-3 text-xs"
                      onClick={() => {
                        const trimmedName = newPresetName.trim()
                        const trimmedPrompt = prompt.trim()
                        if (!trimmedName) {
                          toast.error("Enter a preset name.")
                          return
                        }
                        if (!trimmedPrompt) {
                          toast.error(text.promptRequired)
                          return
                        }
                        setCustomPresets((current) => [
                          ...current,
                          { id: crypto.randomUUID(), name: trimmedName, prompt: trimmedPrompt },
                        ])
                        setIsSavingPreset(false)
                        setNewPresetName("")
                        toast.success(`Preset "${trimmedName}" saved`)
                      }}
                    >
                      Save
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Cancel"
                      className="h-8 w-8 rounded-md"
                      onClick={() => {
                        setIsSavingPreset(false)
                        setNewPresetName("")
                      }}
                    >
                      <XIcon className="size-3.5" />
                    </Button>
                  </div>
                )}
                <div className="flex flex-col gap-1.5 pt-1">
                  <input
                    ref={styleFileInputRef}
                    accept="image/jpeg,image/jpg,image/png,image/webp"
                    className="sr-only"
                    multiple
                    type="file"
                    onChange={(event) => {
                      if (event.target.files?.length) {
                        addStyleUploads(event.target.files)
                      }
                      event.target.value = ""
                    }}
                  />
                  <div
                    onDragOver={(e) => {
                      if (Array.from(e.dataTransfer.types).includes("Files")) {
                        e.preventDefault()
                        e.stopPropagation()
                        e.dataTransfer.dropEffect = "copy"
                        if (!isStyleDropActive) setIsStyleDropActive(true)
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsStyleDropActive(false)
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setIsStyleDropActive(false)
                      if (e.dataTransfer.files.length > 0) {
                        addStyleUploads(e.dataTransfer.files)
                        return
                      }
                      const droppedFiles = Array.from(e.dataTransfer.items)
                        .filter((item) => item.kind === "file")
                        .map((item) => item.getAsFile())
                        .filter((file): file is File => file !== null)
                      if (droppedFiles.length > 0) {
                        addStyleUploads(droppedFiles)
                      }
                    }}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-md transition-colors",
                      isStyleDropActive && "bg-muted/50 ring-1 ring-foreground/40 px-1.5 py-1"
                    )}
                  >
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Style / look (optional)
                    </span>
                    <button
                      type="button"
                      onClick={() => styleFileInputRef.current?.click()}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted",
                        isStyleDropActive && "border-foreground/50 bg-muted"
                      )}
                    >
                      <ImagePlusIcon className="size-3" />
                      + Attachment ({styleUploads.length}/2)
                    </button>
                  </div>
                  {styleUploads.length > 0 && (
                    <div className="flex flex-col gap-1">
                      {styleUploads.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-2 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <img
                              src={item.url}
                              alt={item.file.name}
                              className="size-7 shrink-0 rounded border border-border/50 object-cover"
                            />
                            <span className="truncate text-foreground">{item.file.name}</span>
                          </div>
                          <button
                            type="button"
                            aria-label={`Hapus ${item.file.name}`}
                            onClick={() => {
                              URL.revokeObjectURL(item.url)
                              setStyleUploads((current) => current.filter((u) => u.id !== item.id))
                            }}
                            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
                          >
                            <XIcon className="size-3" />
                          </button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={isExtractingStyle}
                        onClick={() => void handleExtractStyleToPrompt()}
                        className="mt-0.5 w-full text-[11px]"
                      >
                        {isExtractingStyle ? (
                          <LoaderCircleIcon className="size-3 animate-spin" />
                        ) : (
                          <SparklesIcon className="size-3" />
                        )}
                        {isExtractingStyle ? "Extracting..." : "Extract to Prompt (Save Cost)"}
                      </Button>
                    </div>
                  )}
                </div>
              </FieldGroup>
            </Section>

            <Section title={text.sectionOutputTitle} hint={text.sectionOutputHint}>
              <FieldGroup>
                <Field data-invalid={isCustomSize && !customSizeValue ? true : undefined}>
                  <FieldLabel className="text-xs font-semibold text-muted-foreground">
                    {text.aspect}
                  </FieldLabel>
                  <Select
                    items={sizeOptions}
                    value={sizeMode}
                    onValueChange={(value) => setSizeMode(getNextSizeMode(value))}
                  >
                    <SelectTrigger className="studio-control h-11 w-full rounded-md font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="start">
                      <SelectGroup>
                        {sizeOptions.map((item) => (
                          <SelectItem key={item.value} value={item.value} className="font-mono text-xs">
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  {isCustomSize && (
                    <Input
                      aria-invalid={!customSizeValue}
                      className="studio-control mt-2 h-11 rounded-md font-mono text-xs"
                      inputMode="text"
                      placeholder={text.customAspectPlaceholder}
                      spellCheck={false}
                      value={customSize}
                      onChange={(event) => setCustomSize(event.target.value)}
                    />
                  )}
                  <FieldDescription className="text-xs">
                    {selectedSizeLabel}
                  </FieldDescription>
                </Field>

                <div className="grid grid-cols-2 gap-2">
                  <Field>
                    <FieldLabel className="text-xs font-semibold text-muted-foreground">
                      {text.quality}
                    </FieldLabel>
                    <Select
                      items={qualityItems}
                      value={quality}
                      onValueChange={(value) => setQuality(selectValue(value, "auto"))}
                    >
                        <SelectTrigger className="studio-control w-full rounded-md">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {qualityItems.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel className="text-xs font-semibold text-muted-foreground">
                      {text.background}
                    </FieldLabel>
                    <Select
                      items={backgroundItems}
                      value={background}
                      onValueChange={(value) => setBackground(selectValue(value, "auto"))}
                    >
                        <SelectTrigger className="studio-control w-full rounded-md">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {backgroundItems.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>

                <Field
                  orientation="horizontal"
                  className={cn(
                    selectedUploads.length === 0 && !activePreviewUpload && "opacity-45"
                  )}
                >
                  <Switch
                    checked={
                      (selectedUploads.length > 0 || Boolean(activePreviewUpload)) &&
                      preserveOriginalSubject
                    }
                    disabled={selectedUploads.length === 0 && !activePreviewUpload}
                    id="preserve-original-subject"
                    onCheckedChange={setPreserveOriginalSubject}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor="preserve-original-subject" className="text-xs">
                      Preserve original subject
                    </FieldLabel>
                    <FieldDescription className="text-xs">
                      {selectedUploads.length === 0 && !activePreviewUpload
                        ? "Select a photo from the list to enable subject preservation."
                        : "Cuts out the original subject in-browser and composites it onto the AI result."}
                    </FieldDescription>
                  </FieldContent>
                </Field>
                <Field orientation="horizontal">
                  <Switch
                    id="ai-enhance-background"
                    checked={aiEnhanceBackground}
                    onCheckedChange={setAiEnhanceBackground}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor="ai-enhance-background" className="text-xs">
                      AI Enhance
                    </FieldLabel>
                    <FieldDescription className="text-xs">
                      Upscales &amp; sharpens AI output locally.
                    </FieldDescription>
                  </FieldContent>
                </Field>
              </FieldGroup>
            </Section>
            </div>

            {rightPanelTab === "adjust" && (
              <div className="hidden flex-col gap-4 lg:flex">
                <Section title="Adjust" hint="live preview">
                  <div className="mb-2 flex flex-col gap-1.5">
                    {(() => {
                      const hasLayers = Boolean(
                        selectedImage?.backgroundLayerSrc && selectedImage?.subjectLayerSrc
                      )
                      const canPrepareLayers = Boolean(
                        selectedImage &&
                          (activePreviewUpload?.file ?? selectedUploads[0]?.file)
                      )
                      const extraLayers = activeExtraLayers
                      const extraById = new Map(extraLayers.map((l) => [`extra:${l.id}`, l]))
                      type PsdRow = {
                        id: "all" | "original" | "subject" | "shadow" | "background" | `extra:${string}`
                        label: string
                        badge?: string
                        isChildBranch?: boolean
                        hasEye: boolean
                        visible: boolean
                        onToggleEye?: () => void
                        onDelete?: () => void
                        disabled: boolean
                      }
                      const rowById = (id: string): PsdRow | null => {
                        if (id === "subject") {
                          if (
                            !hasLayers &&
                            !selectedImage?.subjectLayerSrc &&
                            result?.model !== "ben2-cutout"
                          ) {
                            return null
                          }
                          return {
                            id: "subject",
                            label: selectedImage?.layerNames?.subject || "Subject",
                            hasEye: hasLayers || Boolean(selectedImage?.subjectLayerSrc),
                            visible: showSubjectLayer,
                            onToggleEye: () => handleToggleLayerVisibility("subject"),
                            disabled: (!hasLayers && !canPrepareLayers) || isPreparingLayers,
                          }
                        }
                        if (id === "shadow" && selectedImage?.shadowLayerSrc) {
                          return {
                            id: "shadow",
                            label: selectedImage?.layerNames?.shadow || "Shadow",
                            hasEye: hasLayers || Boolean(selectedImage?.shadowLayerSrc),
                            visible: showShadowLayer,
                            onToggleEye: () => handleToggleLayerVisibility("shadow"),
                            disabled: isPreparingLayers,
                          }
                        }
                        if (id === "background") {
                          if (!hasLayers && !selectedImage?.backgroundLayerSrc) {
                            return null
                          }
                          return {
                            id: "background",
                            label: selectedImage?.layerNames?.background || "Background",
                            hasEye: hasLayers,
                            visible: showBackgroundLayer,
                            onToggleEye: () => handleToggleLayerVisibility("background"),
                            disabled: (!hasLayers && !canPrepareLayers) || isPreparingLayers,
                          }
                        }
                        if (id.startsWith("extra:")) {
                          const l = extraById.get(id)
                          if (!l) return null
                          return {
                            id: `extra:${l.id}`,
                            label: l.name,
                            badge:
                              l.kind !== "shadow" && l.blendMode !== "normal"
                                ? l.blendMode
                                : undefined,
                            isChildBranch: Boolean(l.linkedToLayerId),
                            hasEye: true,
                            visible: l.visible,
                            onToggleEye: () =>
                              handleUpdateExtraLayer(l.id, { visible: !l.visible }, true),
                            onDelete: () => handleDeleteExtraLayer(l.id),
                            disabled: false,
                          }
                        }
                        return null
                      }
                      const orderedLayerIds = resolveLayerOrder(
                        Boolean(selectedImage?.shadowLayerSrc),
                        extraLayers,
                        selectedImage?.layerOrder
                      )
                      const psdLayers: PsdRow[] = [
                        {
                          id: "all",
                          label:
                            hasLayers || Boolean(selectedImage?.subjectLayerSrc)
                              ? "All (Composite)"
                              : "Result",
                          hasEye: false,
                          visible: true,
                          disabled: false,
                        },
                        ...orderedLayerIds
                          .map(rowById)
                          .filter((r): r is PsdRow => r !== null),
                        ...(activePreviewUpload?.url
                          ? [
                              {
                                id: "original" as const,
                                label: "Original",
                                hasEye: true,
                                visible: showOriginalUnderlay,
                                onToggleEye: () => setShowOriginalUnderlay((v) => !v),
                                disabled: false,
                              },
                            ]
                          : []),
                      ]
                      const canDuplicate = Boolean(
                        selectedImage &&
                          (adjustLayer.startsWith("extra:") ||
                            (adjustLayer === "shadow" && activeShadowPreviewSrc) ||
                            (adjustLayer === "background" && selectedImage.backgroundLayerSrc) ||
                            selectedImage.subjectLayerSrc)
                      )
                      return (
                        <div className="flex flex-col gap-0.5 rounded-lg border bg-background/80 p-1">
                          <div className="flex items-center justify-between px-1 pb-0.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Layers
                            </span>
                            <div className="flex items-center gap-1">
                              <input
                                ref={addLayerInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0]
                                  e.target.value = ""
                                  if (file) void handleAddExtraLayer(file)
                                }}
                              />
                              <button
                                type="button"
                                disabled={!selectedImage}
                                onClick={() => addLayerInputRef.current?.click()}
                                title="Add image layer"
                                className="inline-flex h-5 items-center gap-0.5 rounded border border-border/60 bg-muted/40 px-1.5 text-[10px] font-medium text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <PlusIcon className="h-2.5 w-2.5" />
                                Add
                              </button>
                              <button
                                type="button"
                                disabled={!canDuplicate}
                                onClick={handleDuplicateActiveLayer}
                                title="Duplicate selected layer"
                                className="inline-flex h-5 items-center gap-0.5 rounded border border-border/60 bg-muted/40 px-1.5 text-[10px] font-medium text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <CopyPlusIcon className="h-2.5 w-2.5" />
                                Duplicate
                              </button>
                              {hasLayers && selectedUploads.length > 1 && (
                                <button
                                  type="button"
                                  onClick={handleSyncLayerVisibilityToAll}
                                  title={`Apply layer ON/OFF to ${selectedUploads.length} ticked photos`}
                                  className="inline-flex h-5 items-center rounded border border-border/60 bg-muted/40 px-1.5 text-[10px] font-medium text-foreground transition hover:bg-muted"
                                >
                                  Sync ({selectedUploads.length})
                                </button>
                              )}
                            </div>
                          </div>
                          {psdLayers.map((layer) => {
                            const isActive = adjustLayer === layer.id
                            const isReorderable =
                              !isInlineEraserActive &&
                              layer.id !== "all" &&
                              layer.id !== "original" &&
                              !layer.disabled
                            const isDragOver = dragOverLayerId === layer.id && draggingLayerId !== layer.id
                            return (
                              <div
                                key={layer.id}
                                role="button"
                                tabIndex={layer.disabled ? -1 : 0}
                                aria-disabled={layer.disabled}
                                draggable={isReorderable && renamingLayerId !== layer.id}
                                onDragStart={(e) => {
                                  if (!isReorderable) return
                                  setDraggingLayerId(layer.id)
                                  e.dataTransfer.effectAllowed = "move"
                                  e.dataTransfer.setData("text/plain", layer.id)
                                }}
                                onDragOver={(e) => {
                                  if (!isReorderable || !draggingLayerId) return
                                  e.preventDefault()
                                  e.dataTransfer.dropEffect = "move"
                                  if (dragOverLayerId !== layer.id) setDragOverLayerId(layer.id)
                                }}
                                onDragLeave={() => {
                                  if (dragOverLayerId === layer.id) setDragOverLayerId(null)
                                }}
                                onDrop={(e) => {
                                  e.preventDefault()
                                  const fromId = draggingLayerId || e.dataTransfer.getData("text/plain")
                                  if (fromId && isReorderable) {
                                    handleReorderLayers(fromId, layer.id)
                                  }
                                  setDraggingLayerId(null)
                                  setDragOverLayerId(null)
                                }}
                                onDragEnd={() => {
                                  setDraggingLayerId(null)
                                  setDragOverLayerId(null)
                                }}
                                onClick={() => {
                                  if (!layer.disabled) void handleSelectAdjustLayer(layer.id)
                                }}
                                onKeyDown={(e) => {
                                  if (!layer.disabled && (e.key === "Enter" || e.key === " ")) {
                                    e.preventDefault()
                                    void handleSelectAdjustLayer(layer.id)
                                  }
                                }}
                                className={cn(
                                  "flex h-6.5 items-center gap-1.5 rounded-md px-1.5 text-[11px] transition select-none",
                                  layer.isChildBranch && "ml-4 border-l border-border/60 pl-2",
                                  layer.disabled
                                    ? "cursor-not-allowed opacity-40"
                                    : isReorderable
                                      ? "cursor-grab active:cursor-grabbing"
                                      : "cursor-pointer",
                                  isActive
                                    ? "bg-primary/15 font-semibold text-foreground ring-1 ring-primary/50"
                                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                                  layer.hasEye && !layer.visible && "opacity-55",
                                  draggingLayerId === layer.id && "opacity-40",
                                  isDragOver && "ring-1 ring-primary bg-primary/10"
                                )}
                              >
                                {layer.isChildBranch && (
                                  <span
                                    aria-hidden="true"
                                    className="-ml-0.5 text-[10px] leading-none text-muted-foreground/70"
                                  >
                                    ↳
                                  </span>
                                )}
                                {layer.hasEye && layer.onToggleEye ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      layer.onToggleEye?.()
                                    }}
                                    title={layer.visible ? `Hide ${layer.label}` : `Show ${layer.label}`}
                                    className={cn(
                                      "flex size-5 shrink-0 items-center justify-center rounded border transition",
                                      layer.visible
                                        ? "border-border/60 bg-background/70 text-foreground hover:bg-background"
                                        : "border-transparent bg-transparent text-muted-foreground hover:bg-muted"
                                    )}
                                  >
                                    {layer.visible ? (
                                      <EyeIcon className="h-3 w-3" />
                                    ) : (
                                      <EyeOffIcon className="h-3 w-3" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="flex size-5 shrink-0 items-center justify-center text-[10px] text-muted-foreground">
                                    ◆
                                  </span>
                                )}
                                {renamingLayerId === layer.id ? (
                                  <input
                                    type="text"
                                    autoFocus
                                    value={renameDraft}
                                    onChange={(e) => setRenameDraft(e.target.value)}
                                    onClick={(e) => e.stopPropagation()}
                                    onBlur={() => handleCommitLayerRename(layer.id)}
                                    onKeyDown={(e) => {
                                      e.stopPropagation()
                                      if (e.key === "Enter") {
                                        handleCommitLayerRename(layer.id)
                                      } else if (e.key === "Escape") {
                                        setRenamingLayerId(null)
                                      }
                                    }}
                                    className="h-5 flex-1 min-w-0 rounded border border-primary/50 bg-background px-1 text-[11px] text-foreground outline-none"
                                  />
                                ) : (
                                  <span
                                    onDoubleClick={(e) => {
                                      if (layer.id === "all" || layer.disabled) return
                                      e.stopPropagation()
                                      setRenamingLayerId(layer.id)
                                      setRenameDraft(layer.label)
                                    }}
                                    title={layer.id !== "all" ? "Double-click to rename" : undefined}
                                    className="flex-1 truncate"
                                  >
                                    {layer.label}
                                  </span>
                                )}
                                {layer.badge && (
                                  <span className="rounded bg-muted px-1.5 py-0.5 text-[9.5px] font-medium capitalize text-muted-foreground">
                                    {layer.badge}
                                  </span>
                                )}
                                {layer.onDelete && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      layer.onDelete?.()
                                    }}
                                    title={`Delete ${layer.label}`}
                                    className="flex size-4.5 shrink-0 items-center justify-center rounded text-muted-foreground transition hover:bg-destructive/15 hover:text-destructive"
                                  >
                                    <Trash2Icon className="h-2.5 w-2.5" />
                                  </button>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )
                    })()}
                    {isInlineEraserActive && (
                      <div className="rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-[10.5px] text-foreground">
                        <strong>Opacity</strong>, <strong>Move</strong>, and <strong>Color</strong> can be adjusted live; click <strong>Apply</strong> to save brush strokes.
                      </div>
                    )}
                    <div className="flex flex-col gap-1.5">
                    {(selectedImage?.backgroundLayerSrc && selectedImage?.subjectLayerSrc) ||
                    (adjustLayer === "shadow" && selectedImage?.shadowLayerSrc) ? (
                      <div className="flex flex-col gap-2">
                        {adjustLayer === "shadow" && selectedImage.shadowLayerSrc && !showShadowLayer && (
                          <p className="text-[11px] text-muted-foreground">
                            Turn Shadow ON above to adjust shadow settings.
                          </p>
                        )}
                        {adjustLayer === "shadow" && selectedImage.shadowLayerSrc && showShadowLayer && (
                          <div className="rounded-lg border bg-muted/20 p-2.5 space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                              <span>Shadow Layer</span>
                            </div>
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  disabled={isUpdatingShadow}
                                  onClick={() =>
                                    void handleUpdateShadowSettings(
                                      { autoFit: true },
                                      { regenerateTexture: true }
                                    )
                                  }
                                  className="h-7 flex-1 text-xs"
                                >
                                  <SparklesIcon data-icon="inline-start" />
                                  {isUpdatingShadow ? "Matching..." : "Auto Match Shadow"}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void handleResetShadow()}
                                  className="h-7 shrink-0 px-2.5 text-[11px]"
                                >
                                  Reset
                                </Button>
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setEraserTargetExtraId(null)
                                  setEraserInitialTarget("shadow")
                                  if (effectiveCanvasViewMode === "original") setCanvasViewMode("compare")
                                  setIsSubjectEraserOpen(true)
                                }}
                                className="h-7 w-full text-xs"
                              >
                                <EraserIcon data-icon="inline-start" />
                                Clean Shadow Edge (Eraser)
                              </Button>
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-muted-foreground">Opacity</span>
                                <span className="font-mono">{activeShadowSettings.opacity}%</span>
                              </div>
                              <Slider
                                min={0}
                                max={100}
                                step={1}
                                value={[activeShadowSettings.opacity]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ opacity: next })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ opacity: next }, { bakeComposite: true })
                                  }
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-muted-foreground">Direction</span>
                                <span className="font-mono">{activeShadowSettings.directionDeg}°</span>
                              </div>
                              <Slider
                                min={-45}
                                max={45}
                                step={1}
                                value={[activeShadowSettings.directionDeg]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ directionDeg: next, autoFit: false })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ directionDeg: next, autoFit: false }, { bakeComposite: true })
                                  }
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-muted-foreground">Length</span>
                                <span className="font-mono">{Math.round((activeShadowSettings.depth ?? 0.36) * 100)}%</span>
                              </div>
                              <Slider
                                min={20}
                                max={150}
                                step={1}
                                value={[Math.round((activeShadowSettings.depth ?? 0.36) * 100)]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ depth: next / 100, autoFit: false })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ depth: next / 100, autoFit: false }, { bakeComposite: true })
                                  }
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-muted-foreground">Wall reach</span>
                                <span className="font-mono">{activeShadowSettings.wallReach ?? 0}%</span>
                              </div>
                              <Slider
                                min={0}
                                max={100}
                                step={1}
                                value={[activeShadowSettings.wallReach ?? 0]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ wallReach: next, autoFit: false })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ wallReach: next, autoFit: false }, { bakeComposite: true })
                                  }
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span
                                  title="Double-click to reset"
                                  onDoubleClick={() =>
                                    void handleUpdateShadowSettings(
                                      { widthPct: 100 },
                                      { bakeComposite: true }
                                    )
                                  }
                                  className="cursor-pointer text-muted-foreground select-none hover:text-foreground"
                                >
                                  Width
                                </span>
                                <span className="font-mono">{activeShadowSettings.widthPct ?? 100}%</span>
                              </div>
                              <Slider
                                min={60}
                                max={140}
                                step={1}
                                value={[activeShadowSettings.widthPct ?? 100]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ widthPct: next })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ widthPct: next }, { bakeComposite: true })
                                  }
                                }}
                              />
                            </div>
                            <div className="flex items-center justify-between pt-0.5">
                              <span className="text-[11px] font-semibold text-muted-foreground">
                                Position
                              </span>
                              <div className="flex items-center gap-1">
                                {canRevertMove && (
                                  <button
                                    type="button"
                                    onClick={handleRevertMove}
                                    title="Kembali ke posisi sebelum mulai geser"
                                    className="inline-flex h-5 items-center rounded border border-border/60 bg-background/60 px-1.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                                  >
                                    Revert
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={handleToggleMoveTool}
                                  title="Geser pakai mouse di kanvas atau tombol panah (Shift+Panah lebih cepat)"
                                  className={cn(
                                    "inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition",
                                    moveToolEnabled
                                      ? "border-primary bg-primary/20 text-primary"
                                      : "border-border/60 bg-background/60 text-muted-foreground hover:text-foreground"
                                  )}
                                >
                                  <MoveIcon className="h-2.5 w-2.5" />
                                  {moveToolEnabled ? "Moving" : "Move"}
                                </button>
                              </div>
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span
                                  title="Double-click to reset"
                                  onDoubleClick={() =>
                                    void handleUpdateShadowSettings({ offsetX: 0 }, { bakeComposite: true })
                                  }
                                  className="cursor-pointer text-muted-foreground select-none hover:text-foreground"
                                >
                                  Move Left / Right
                                </span>
                                <span className="font-mono">{activeShadowSettings.offsetX ?? 0}%</span>
                              </div>
                              <Slider
                                min={-150}
                                max={150}
                                step={0.1}
                                value={[activeShadowSettings.offsetX ?? 0]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ offsetX: Math.round(next * 10) / 10 })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ offsetX: Math.round(next * 10) / 10 }, { bakeComposite: true })
                                  }
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span
                                  title="Double-click to reset"
                                  onDoubleClick={() =>
                                    void handleUpdateShadowSettings({ offsetY: 0 }, { bakeComposite: true })
                                  }
                                  className="cursor-pointer text-muted-foreground select-none hover:text-foreground"
                                >
                                  Move Up / Down
                                </span>
                                <span className="font-mono">{activeShadowSettings.offsetY ?? 0}%</span>
                              </div>
                              <Slider
                                min={-150}
                                max={150}
                                step={0.1}
                                value={[activeShadowSettings.offsetY ?? 0]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ offsetY: Math.round(next * 10) / 10 })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ offsetY: Math.round(next * 10) / 10 }, { bakeComposite: true })
                                  }
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-muted-foreground">Softness</span>
                                <span className="font-mono">{activeShadowSettings.blur}px</span>
                              </div>
                              <Slider
                                min={2}
                                max={120}
                                step={1}
                                value={[activeShadowSettings.blur]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ blur: next })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    void handleUpdateShadowSettings({ blur: next }, { bakeComposite: true })
                                  }
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    ) : !selectedImage?.subjectLayerSrc &&
                      Boolean(selectedImage && (activePreviewUpload?.file ?? selectedUploads[0]?.file)) ? (
                      <div className="rounded-lg border bg-muted/20 p-2 space-y-1.5">
                        {confirmSplitLayers ? (
                          <>
                            <p className="text-[11px] leading-snug text-muted-foreground">
                              Split <strong>Subject</strong> from original photo and{" "}
                              <strong>Background</strong> from generated result?
                            </p>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isPreparingLayers}
                                onClick={() => {
                                  setConfirmSplitLayers(false)
                                  void handleSelectAdjustLayer("subject")
                                }}
                                className="h-7 flex-1 text-xs"
                              >
                                {isPreparingLayers ? "Splitting..." : "Split Now"}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isPreparingLayers}
                                onClick={() => setConfirmSplitLayers(false)}
                                className="h-7 px-2.5 text-xs"
                              >
                                Cancel
                              </Button>
                            </div>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isPreparingLayers}
                            onClick={() => setConfirmSplitLayers(true)}
                            className="h-7 w-full text-xs"
                          >
                            <ScissorsIcon className="mr-1.5 size-3.5" />
                            Split Subject &amp; Background
                          </Button>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        Enable Preserve original subject to adjust Subject &amp; Background separately.
                      </p>
                    )}
                    </div>
                  </div>
                  <div>
                  {adjustLayer.startsWith("extra:") && (() => {
                    const activeExtra = activeExtraLayers.find(
                      (l) => `extra:${l.id}` === adjustLayer
                    )
                    if (!activeExtra) return null
                    if (activeExtra.kind === "shadow") {
                      const shSettings = activeExtra.shadowSettings ?? {
                        ...DEFAULT_SHADOW_SETTINGS,
                        opacity: activeExtra.opacity,
                        offsetX: activeExtra.offsetX,
                        offsetY: activeExtra.offsetY,
                      }
                      return (
                        <div className="mb-2 rounded-lg border bg-muted/20 p-2.5 space-y-2">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                            <span className="truncate">{activeExtra.name}</span>
                            <button
                              type="button"
                              onClick={() => handleDeleteExtraLayer(activeExtra.id)}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-destructive hover:bg-destructive/15"
                            >
                              <Trash2Icon className="h-3 w-3" />
                              Delete
                            </button>
                          </div>
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isUpdatingShadow}
                                onClick={() => void handleAutoMatchExtraShadowLayer(activeExtra.id)}
                                className="h-7 flex-1 text-xs"
                              >
                                <SparklesIcon data-icon="inline-start" />
                                {isUpdatingShadow ? "Matching..." : "Auto Match Shadow"}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  if (activeExtra.shadowEditedManually || activeExtra.shadowOriginalSrc) {
                                    setLiveExtraLayer(null)
                                    updateSelectedImageExtraLayers((layers) =>
                                      layers.map((l) => {
                                        if (l.id !== activeExtra.id) return l
                                        const keepEdited = Boolean(l.shadowEditedManually)
                                        const anchorX = l.shadowSettings?.anchorOffsetX ?? 0
                                        const anchorY = l.shadowSettings?.anchorOffsetY ?? 0
                                        return {
                                          ...l,
                                          src: keepEdited
                                            ? (l.shadowUnblurredSrc ?? l.src)
                                            : (l.shadowOriginalSrc ?? l.src),
                                          opacity: 100,
                                          offsetX: anchorX,
                                          offsetY: anchorY,
                                          shadowEditedManually: keepEdited,
                                          shadowUnblurredSrc: keepEdited
                                            ? l.shadowUnblurredSrc
                                            : undefined,
                                          shadowSettings: {
                                            ...(l.shadowSettings ?? DEFAULT_SHADOW_SETTINGS),
                                            enabled: true,
                                            opacity: 100,
                                            offsetX: anchorX,
                                            offsetY: anchorY,
                                            widthPct: 100,
                                            blur: 18,
                                          },
                                        }
                                      })
                                    )
                                    return
                                  }
                                  void handleUpdateExtraShadowLayer(
                                    activeExtra.id,
                                    {
                                      ...DEFAULT_SHADOW_SETTINGS,
                                      enabled: true,
                                      autoFit: true,
                                    },
                                    true
                                  )
                                }}
                                className="h-7 shrink-0 px-2.5 text-[11px]"
                              >
                                Reset
                              </Button>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setEraserTargetExtraId(activeExtra.id)
                                setEraserInitialTarget("shadow")
                                if (effectiveCanvasViewMode === "original") setCanvasViewMode("compare")
                                setIsSubjectEraserOpen(true)
                              }}
                              className="h-7 w-full text-xs"
                            >
                              <EraserIcon data-icon="inline-start" />
                              Clean Shadow Edge (Eraser)
                            </Button>
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Opacity</span>
                              <span className="font-mono">{shSettings.opacity}%</span>
                            </div>
                            <Slider
                              min={0}
                              max={100}
                              step={1}
                              value={[shSettings.opacity]}
                              onValueChange={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { opacity: next })
                                }
                              }}
                              onValueCommitted={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { opacity: next }, true)
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Direction</span>
                              <span className="font-mono">{Math.round(shSettings.directionDeg)}°</span>
                            </div>
                            <Slider
                              min={-65}
                              max={65}
                              step={1}
                              value={[shSettings.directionDeg]}
                              onValueChange={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { directionDeg: next, autoFit: false })
                                }
                              }}
                              onValueCommitted={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { directionDeg: next, autoFit: false }, true)
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Length</span>
                              <span className="font-mono">{Math.round((shSettings.depth ?? 0.36) * 100)}%</span>
                            </div>
                            <Slider
                              min={15}
                              max={150}
                              step={2}
                              value={[Math.round((shSettings.depth ?? 0.36) * 100)]}
                              onValueChange={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { depth: next / 100, autoFit: false })
                                }
                              }}
                              onValueCommitted={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { depth: next / 100, autoFit: false }, true)
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Wall reach</span>
                              <span className="font-mono">{Math.round(shSettings.wallReach ?? 0)}%</span>
                            </div>
                            <Slider
                              min={0}
                              max={100}
                              step={2}
                              value={[Math.round(shSettings.wallReach ?? 0)]}
                              onValueChange={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { wallReach: next, autoFit: false })
                                }
                              }}
                              onValueCommitted={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { wallReach: next, autoFit: false }, true)
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Width</span>
                              <span className="font-mono">{Math.round(shSettings.widthPct ?? 100)}%</span>
                            </div>
                            <Slider
                              min={60}
                              max={140}
                              step={1}
                              value={[Math.round(shSettings.widthPct ?? 100)]}
                              onValueChange={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { widthPct: next })
                                }
                              }}
                              onValueCommitted={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { widthPct: next }, true)
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Move Left / Right</span>
                              <span className="font-mono">{shSettings.offsetX ?? 0}%</span>
                            </div>
                            <Slider
                              min={-150}
                              max={150}
                              step={0.1}
                              value={[shSettings.offsetX ?? 0]}
                              onValueChange={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { offsetX: Math.round(next * 10) / 10 })
                                }
                              }}
                              onValueCommitted={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { offsetX: Math.round(next * 10) / 10 }, true)
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Move Up / Down</span>
                              <span className="font-mono">{shSettings.offsetY ?? 0}%</span>
                            </div>
                            <Slider
                              min={-150}
                              max={150}
                              step={0.1}
                              value={[shSettings.offsetY ?? 0]}
                              onValueChange={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { offsetY: Math.round(next * 10) / 10 })
                                }
                              }}
                              onValueCommitted={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { offsetY: Math.round(next * 10) / 10 }, true)
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Softness</span>
                              <span className="font-mono">{shSettings.blur}px</span>
                            </div>
                            <Slider
                              min={2}
                              max={120}
                              step={1}
                              value={[shSettings.blur]}
                              onValueChange={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { blur: next })
                                }
                              }}
                              onValueCommitted={(vals) => {
                                const next = Array.isArray(vals) ? vals[0] : vals
                                if (typeof next === "number") {
                                  void handleUpdateExtraShadowLayer(activeExtra.id, { blur: next }, true)
                                }
                              }}
                            />
                          </div>
                        </div>
                      )
                    }
                    return (
                      <div className="mb-2 rounded-lg border bg-muted/20 p-2.5 space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                          <span className="truncate">{activeExtra.name}</span>
                          <button
                            type="button"
                            onClick={() => handleDeleteExtraLayer(activeExtra.id)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-destructive hover:bg-destructive/15"
                          >
                            <Trash2Icon className="h-3 w-3" />
                            Delete
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEraserTargetExtraId(activeExtra.id)
                              setEraserInitialTarget("shadow")
                              if (effectiveCanvasViewMode === "original") setCanvasViewMode("compare")
                              setIsSubjectEraserOpen(true)
                            }}
                            className="h-7 flex-1 text-xs"
                          >
                            <EraserIcon data-icon="inline-start" />
                            Clean Layer Edge
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={isUpdatingShadow}
                            onClick={() => void handleAddShadowForExtraLayer(activeExtra.id)}
                            className="h-7 shrink-0 px-2 text-[11px]"
                            title="Generate realistic cast + contact shadow for this layer"
                          >
                            <SparklesIcon data-icon="inline-start" />
                            {isUpdatingShadow
                              ? "Adding..."
                              : activeExtraLayers.some((l) => l.linkedToLayerId === activeExtra.id)
                                ? "Update Shadow"
                                : "Add Shadow"}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              handleUpdateExtraLayer(
                                activeExtra.id,
                                {
                                  opacity: 100,
                                  scale: 100,
                                  offsetX: 0,
                                  offsetY: 0,
                                  brightness: 100,
                                  highlights: 0,
                                  contrast: 100,
                                  saturation: 100,
                                  warmth: 0,
                                },
                                true
                              )
                            }
                            className="h-7 shrink-0 px-2.5 text-[11px]"
                          >
                            Reset
                          </Button>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-muted-foreground">Opacity</span>
                            <span className="font-mono">{activeExtra.opacity}%</span>
                          </div>
                          <Slider
                            min={0}
                            max={100}
                            step={1}
                            value={[activeExtra.opacity]}
                            onValueChange={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateExtraLayer(activeExtra.id, { opacity: next })
                              }
                            }}
                            onValueCommitted={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateExtraLayer(activeExtra.id, { opacity: next }, true)
                              }
                            }}
                          />
                        </div>
                        {(
                          [
                            { key: "brightness", label: "Brightness", min: 50, max: 150, unit: "%", def: 100 },
                            { key: "highlights", label: "Highlights", min: -100, max: 100, unit: "%", def: 0 },
                            { key: "contrast", label: "Contrast", min: 50, max: 150, unit: "%", def: 100 },
                            { key: "saturation", label: "Saturation", min: 0, max: 200, unit: "%", def: 100 },
                            { key: "warmth", label: "Warmth", min: -60, max: 60, unit: "%", def: 0 },
                          ] as const
                        ).map((item) => {
                          const val = activeExtra[item.key] ?? item.def
                          return (
                            <div key={item.key} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span
                                  title="Double-click to reset"
                                  onDoubleClick={() =>
                                    handleUpdateExtraLayer(activeExtra.id, { [item.key]: item.def }, true)
                                  }
                                  className="cursor-pointer text-muted-foreground select-none hover:text-foreground"
                                >
                                  {item.label}
                                </span>
                                <span className="font-mono">{val}{item.unit}</span>
                              </div>
                              <Slider
                                min={item.min}
                                max={item.max}
                                step={1}
                                value={[val]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    handleUpdateExtraLayer(activeExtra.id, { [item.key]: next })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    handleUpdateExtraLayer(activeExtra.id, { [item.key]: next }, true)
                                  }
                                }}
                              />
                            </div>
                          )
                        })}
                        {(!activeExtra.kind || activeExtra.kind === "image") && (
                          <>
                            <div className="space-y-1">
                              <span className="text-[11px] text-muted-foreground">Blend</span>
                              <select
                                value={activeExtra.blendMode}
                                onChange={(e) =>
                                  handleUpdateExtraLayer(
                                    activeExtra.id,
                                    { blendMode: e.target.value as ExtraLayerBlendMode },
                                    true
                                  )
                                }
                                className="h-7 w-full rounded-md border bg-background px-1.5 text-[11px]"
                              >
                                <option value="normal">Normal</option>
                                <option value="multiply">Multiply</option>
                                <option value="screen">Screen</option>
                                <option value="overlay">Overlay</option>
                              </select>
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-muted-foreground">Scale</span>
                                <span className="font-mono">{activeExtra.scale}%</span>
                              </div>
                              <Slider
                                min={20}
                                max={200}
                                step={1}
                                value={[activeExtra.scale]}
                                onValueChange={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    handleUpdateExtraLayer(activeExtra.id, { scale: next })
                                  }
                                }}
                                onValueCommitted={(vals) => {
                                  const next = Array.isArray(vals) ? vals[0] : vals
                                  if (typeof next === "number") {
                                    handleUpdateExtraLayer(activeExtra.id, { scale: next }, true)
                                  }
                                }}
                              />
                            </div>
                          </>
                        )}
                        <div className="flex items-center justify-between pt-0.5">
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            Position
                          </span>
                          <div className="flex items-center gap-1">
                            {canRevertMove && (
                              <button
                                type="button"
                                onClick={handleRevertMove}
                                title="Kembali ke posisi sebelum mulai geser"
                                className="inline-flex h-5 items-center rounded border border-border/60 bg-background/60 px-1.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                              >
                                Revert
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleToggleMoveTool}
                              title="Geser pakai mouse di kanvas atau tombol panah (Shift+Panah lebih cepat)"
                              className={cn(
                                "inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition",
                                moveToolEnabled
                                  ? "border-primary bg-primary/20 text-primary"
                                  : "border-border/60 bg-background/60 text-muted-foreground hover:text-foreground"
                              )}
                            >
                              <MoveIcon className="h-2.5 w-2.5" />
                              {moveToolEnabled ? "Moving" : "Move"}
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-muted-foreground">Move Left / Right</span>
                            <span className="font-mono">{activeExtra.offsetX}%</span>
                          </div>
                          <Slider
                            min={-150}
                            max={150}
                            step={0.1}
                            value={[activeExtra.offsetX]}
                            onValueChange={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateExtraLayer(activeExtra.id, {
                                  offsetX: Math.round(next * 10) / 10,
                                })
                              }
                            }}
                            onValueCommitted={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateExtraLayer(
                                  activeExtra.id,
                                  { offsetX: Math.round(next * 10) / 10 },
                                  true
                                )
                              }
                            }}
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-muted-foreground">Move Up / Down</span>
                            <span className="font-mono">{activeExtra.offsetY}%</span>
                          </div>
                          <Slider
                            min={-150}
                            max={150}
                            step={0.1}
                            value={[activeExtra.offsetY]}
                            onValueChange={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateExtraLayer(activeExtra.id, {
                                  offsetY: Math.round(next * 10) / 10,
                                })
                              }
                            }}
                            onValueCommitted={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateExtraLayer(
                                  activeExtra.id,
                                  { offsetY: Math.round(next * 10) / 10 },
                                  true
                                )
                              }
                            }}
                          />
                        </div>
                      </div>
                    )
                  })()}
                  {adjustLayer !== "shadow" && !adjustLayer.startsWith("extra:") && (
                  <FieldGroup className="gap-2">
                    <div className="space-y-1.5">
                      {selectedImage?.subjectLayerSrc &&
                        (result?.model === "ben2-cutout" || adjustLayer === "subject") && (
                          <>
                            {selectedImage?.backgroundLayerSrc && adjustLayer === "subject" ? (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  disabled={isHarmonizing}
                                  onClick={() => void handleAutoMatchSubject()}
                                  className="h-7 flex-1 text-xs"
                                >
                                  <SparklesIcon data-icon="inline-start" />
                                  {isHarmonizing ? "Matching..." : "Auto Match Background"}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 shrink-0 px-2.5 text-[11px]"
                                  disabled={
                                    activeAdjustments.brightness === DEFAULT_ADJUSTMENTS.brightness &&
                                    activeAdjustments.highlights === DEFAULT_ADJUSTMENTS.highlights &&
                                    activeAdjustments.contrast === DEFAULT_ADJUSTMENTS.contrast &&
                                    activeAdjustments.saturation === DEFAULT_ADJUSTMENTS.saturation &&
                                    activeAdjustments.warmth === DEFAULT_ADJUSTMENTS.warmth &&
                                    activeAdjustments.blur === DEFAULT_ADJUSTMENTS.blur &&
                                    activeAdjustments.vignette === DEFAULT_ADJUSTMENTS.vignette &&
                                    !hasSubjectOffset
                                  }
                                  onClick={() => {
                                    const prev =
                                      layerAdjustmentsByRefId[activeHistoryKey] ??
                                      DEFAULT_LAYER_ADJUSTMENTS
                                    const nextAdj = {
                                      ...prev,
                                      subject: { ...DEFAULT_ADJUSTMENTS },
                                    }
                                    setLiveSubjectOffset(null)
                                    setLayerAdjustmentsByRefId((current) => ({
                                      ...current,
                                      [activeHistoryKey]: nextAdj,
                                    }))
                                    updateSelectedImageLayersState(() => ({
                                      layerAdjustments: nextAdj,
                                      subjectOffset: { x: 0, y: 0 },
                                    }))
                                  }}
                                >
                                  Reset
                                </Button>
                              </div>
                            ) : null}
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setEraserTargetExtraId(null)
                                  setEraserInitialTarget("subject")
                                  if (effectiveCanvasViewMode === "original") setCanvasViewMode("compare")
                                  setIsSubjectEraserOpen(true)
                                }}
                                className="h-7 flex-1 text-xs"
                              >
                                <EraserIcon data-icon="inline-start" />
                                Clean Subject Edge (Eraser)
                              </Button>
                              {adjustLayer === "subject" && activePreviewUpload?.file && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  title="Crop ulang subjek dari foto asli tanpa generate ulang background"
                                  className="h-7 shrink-0 px-2.5 text-xs"
                                  onClick={() => {
                                    const file = activePreviewUpload.file
                                    const targetHistoryKey = activeHistoryKey
                                    const targetImageIndex = selectedImageIndex
                                    const toastId = toast.loading("Re-cropping subject...")
                                    void (async () => {
                                      try {
                                        const { removeBackgroundCutout } = await import(
                                          "@/lib/subject-composite"
                                        )
                                        const cutoutBlob = await removeBackgroundCutout(file, {
                                          bypassCache: true,
                                        })
                                        const cutoutDataUrl = await blobToDataUrl(cutoutBlob)
                                        let finalSubjectSrc = cutoutDataUrl
                                        let nextSubjectFit = selectedImage?.subjectFit
                                        let nextSrc = selectedImage?.backgroundLayerSrc
                                          ? selectedImage?.src
                                          : cutoutDataUrl
                                        if (selectedImage?.backgroundLayerSrc) {
                                          const matched = await harmonizeSubjectWithBackground(
                                            cutoutDataUrl,
                                            selectedImage.backgroundLayerSrc,
                                            0.55,
                                            { cleanPlate: true, originalSrc: activePreviewUpload.url }
                                          )
                                          finalSubjectSrc = matched.subjectLayerSrc
                                          nextSubjectFit = matched.subjectFit ?? nextSubjectFit
                                          nextSrc = matched.compositedSrc
                                        }
                                        updateSelectedImageLayersState(
                                          (img) => ({
                                            ...img,
                                            src: nextSrc ?? img.src,
                                            subjectLayerSrc: finalSubjectSrc,
                                            subjectFit: nextSubjectFit,
                                          }),
                                          { historyKey: targetHistoryKey, imageIndex: targetImageIndex }
                                        )
                                        toast.success("Subject re-cropped!", { id: toastId })
                                      } catch (err) {
                                        toast.error(
                                          err instanceof Error ? err.message : "Re-crop failed.",
                                          { id: toastId }
                                        )
                                      }
                                    })()
                                  }}
                                >
                                  <ScissorsIcon className="size-3.5" />
                                  Re-crop
                                </Button>
                              )}
                              {!(selectedImage?.backgroundLayerSrc && adjustLayer === "subject") && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 shrink-0 px-2.5 text-[11px]"
                                  disabled={
                                    activeAdjustments.brightness === DEFAULT_ADJUSTMENTS.brightness &&
                                    activeAdjustments.highlights === DEFAULT_ADJUSTMENTS.highlights &&
                                    activeAdjustments.contrast === DEFAULT_ADJUSTMENTS.contrast &&
                                    activeAdjustments.saturation === DEFAULT_ADJUSTMENTS.saturation &&
                                    activeAdjustments.warmth === DEFAULT_ADJUSTMENTS.warmth &&
                                    activeAdjustments.blur === DEFAULT_ADJUSTMENTS.blur &&
                                    activeAdjustments.vignette === DEFAULT_ADJUSTMENTS.vignette &&
                                    !(adjustLayer === "subject" && hasSubjectOffset) &&
                                    !(adjustLayer === "background" && hasBackgroundOffset)
                                  }
                                  onClick={() => {
                                    const prev =
                                      layerAdjustmentsByRefId[activeHistoryKey] ??
                                      DEFAULT_LAYER_ADJUSTMENTS
                                    const targetLayer =
                                      adjustLayer === "subject" || adjustLayer === "background"
                                        ? adjustLayer
                                        : "all"
                                    const nextAdj = {
                                      ...prev,
                                      [targetLayer]: { ...DEFAULT_ADJUSTMENTS },
                                    }
                                    setLayerAdjustmentsByRefId((current) => ({
                                      ...current,
                                      [activeHistoryKey]: nextAdj,
                                    }))
                                    updateSelectedImageLayersState(() => ({
                                      layerAdjustments: nextAdj,
                                    }))
                                    if (adjustLayer === "subject" && hasSubjectOffset) {
                                      handleUpdateSubjectOffset({ x: 0, y: 0 }, true)
                                    }
                                    if (adjustLayer === "background" && hasBackgroundOffset) {
                                      handleUpdateBackgroundOffset({ x: 0, y: 0 }, true)
                                    }
                                  }}
                                >
                                  Reset
                                </Button>
                              )}
                            </div>
                            {adjustLayer === "subject" && !selectedImage?.shadowLayerSrc && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isUpdatingShadow}
                                onClick={() => void handleAddShadowForSubject()}
                                className="h-7 w-full text-xs"
                              >
                                <SparklesIcon data-icon="inline-start" />
                                {isUpdatingShadow ? "Adding Shadow..." : "Add Shadow"}
                              </Button>
                            )}
                          </>
                        )}
                      {!(
                        selectedImage?.subjectLayerSrc &&
                        (result?.model === "ben2-cutout" ||
                          (adjustLayer === "subject" && selectedImage?.backgroundLayerSrc))
                      ) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 w-full text-xs"
                          disabled={
                            activeAdjustments.brightness === DEFAULT_ADJUSTMENTS.brightness &&
                            activeAdjustments.highlights === DEFAULT_ADJUSTMENTS.highlights &&
                            activeAdjustments.contrast === DEFAULT_ADJUSTMENTS.contrast &&
                            activeAdjustments.saturation === DEFAULT_ADJUSTMENTS.saturation &&
                            activeAdjustments.warmth === DEFAULT_ADJUSTMENTS.warmth &&
                            activeAdjustments.blur === DEFAULT_ADJUSTMENTS.blur &&
                            activeAdjustments.vignette === DEFAULT_ADJUSTMENTS.vignette &&
                            !(adjustLayer === "background" && hasBackgroundOffset)
                          }
                          onClick={() => {
                            const prev =
                              layerAdjustmentsByRefId[activeHistoryKey] ??
                              DEFAULT_LAYER_ADJUSTMENTS
                            const targetLayer =
                              adjustLayer === "subject" || adjustLayer === "background"
                                ? adjustLayer
                                : "all"
                            const nextAdj = {
                              ...prev,
                              [targetLayer]: { ...DEFAULT_ADJUSTMENTS },
                            }
                            setLayerAdjustmentsByRefId((current) => ({
                              ...current,
                              [activeHistoryKey]: nextAdj,
                            }))
                            updateSelectedImageLayersState(() => ({ layerAdjustments: nextAdj }))
                            if (adjustLayer === "background" && hasBackgroundOffset) {
                              handleUpdateBackgroundOffset({ x: 0, y: 0 }, true)
                            }
                          }}
                        >
                          Reset
                        </Button>
                      )}
                    </div>
                    {(
                      [
                        { key: "brightness", label: "Brightness", min: 50, max: 150, unit: "%" },
                        { key: "highlights", label: "Highlights", min: -100, max: 100, unit: "%" },
                        { key: "contrast", label: "Contrast", min: 50, max: 150, unit: "%" },
                        { key: "saturation", label: "Saturation", min: 0, max: 200, unit: "%" },
                        { key: "warmth", label: "Warmth", min: -60, max: 60, unit: "%" },
                        { key: "blur", label: "Blur", min: 0, max: 20, unit: "px" },
                        { key: "vignette", label: "Vignette", min: 0, max: 100, unit: "%" },
                      ] as const
                    )
                      .filter(
                        (item) =>
                          adjustLayer !== "subject" ||
                          (item.key !== "blur" && item.key !== "vignette")
                      )
                      .map((item) => (
                      <Field key={item.key}>
                        <div className="flex items-center justify-between">
                          <FieldLabel
                            title="Double-click to reset"
                            onDoubleClick={() => {
                              const prev =
                                layerAdjustmentsByRefId[activeHistoryKey] ??
                                DEFAULT_LAYER_ADJUSTMENTS
                              const targetLayer =
                                adjustLayer === "subject" || adjustLayer === "background"
                                  ? adjustLayer
                                  : "all"
                              const nextAdj = {
                                ...prev,
                                [targetLayer]: {
                                  ...prev[targetLayer],
                                  [item.key]: DEFAULT_ADJUSTMENTS[item.key],
                                },
                              }
                              setLayerAdjustmentsByRefId((current) => ({
                                ...current,
                                [activeHistoryKey]: nextAdj,
                              }))
                              updateSelectedImageLayersState(() => ({ layerAdjustments: nextAdj }))
                            }}
                            className="cursor-pointer text-xs font-semibold text-muted-foreground select-none hover:text-foreground"
                          >
                            {item.label}
                          </FieldLabel>
                          <span className="font-mono text-xs text-foreground">
                            {activeAdjustments[item.key]}{item.unit}
                          </span>
                        </div>
                        <Slider
                          min={item.min}
                          max={item.max}
                          step={1}
                          value={[activeAdjustments[item.key]]}
                          onValueChange={(vals) => {
                            const nextVal = Array.isArray(vals) ? vals[0] : vals
                            if (typeof nextVal === "number") {
                              setLayerAdjustmentsByRefId((current) => {
                                const prev = current[activeHistoryKey] ?? DEFAULT_LAYER_ADJUSTMENTS
                                const targetLayer =
                                  adjustLayer === "subject" || adjustLayer === "background"
                                    ? adjustLayer
                                    : "all"
                                return {
                                  ...current,
                                  [activeHistoryKey]: {
                                    ...prev,
                                    [targetLayer]: {
                                      ...prev[targetLayer],
                                      [item.key]: nextVal,
                                    },
                                  },
                                }
                              })
                            }
                          }}
                          onValueCommitted={(vals) => {
                            const nextVal = Array.isArray(vals) ? vals[0] : vals
                            if (typeof nextVal === "number") {
                              const prev =
                                layerAdjustmentsByRefId[activeHistoryKey] ??
                                DEFAULT_LAYER_ADJUSTMENTS
                              const targetLayer =
                                adjustLayer === "subject" || adjustLayer === "background"
                                  ? adjustLayer
                                  : "all"
                              const nextAdj = {
                                ...prev,
                                [targetLayer]: {
                                  ...prev[targetLayer],
                                  [item.key]: nextVal,
                                },
                              }
                              updateSelectedImageLayersState(() => ({ layerAdjustments: nextAdj }))
                            }
                          }}
                        />
                      </Field>
                    ))}
                    {selectedImage?.backgroundLayerSrc && adjustLayer === "background" && (
                      <div className="rounded-lg border bg-muted/20 p-2 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            Background Position
                          </span>
                          <div className="flex items-center gap-1">
                            {canRevertMove && (
                              <button
                                type="button"
                                onClick={handleRevertMove}
                                title="Kembali ke posisi sebelum mulai geser"
                                className="inline-flex h-5 items-center rounded border border-border/60 bg-background/60 px-1.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                              >
                                Revert
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleToggleMoveTool}
                              title="Geser pakai mouse di kanvas atau tombol panah (Shift+Panah lebih cepat)"
                              className={cn(
                                "inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition",
                                moveToolEnabled
                                  ? "border-primary bg-primary/20 text-primary"
                                  : "border-border/60 bg-background/60 text-muted-foreground hover:text-foreground"
                              )}
                            >
                              <MoveIcon className="h-2.5 w-2.5" />
                              {moveToolEnabled ? "Moving" : "Move"}
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              title="Double-click to reset"
                              onDoubleClick={() => handleUpdateBackgroundOffset({ x: 0 }, true)}
                              className="cursor-pointer text-muted-foreground select-none hover:text-foreground"
                            >
                              Move Left / Right
                            </span>
                            <span className="font-mono">{activeBackgroundOffset.x}%</span>
                          </div>
                          <Slider
                            min={-150}
                            max={150}
                            step={0.1}
                            value={[activeBackgroundOffset.x]}
                            onValueChange={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateBackgroundOffset({ x: Math.round(next * 10) / 10 })
                              }
                            }}
                            onValueCommitted={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateBackgroundOffset({ x: Math.round(next * 10) / 10 }, true)
                              }
                            }}
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              title="Double-click to reset"
                              onDoubleClick={() => handleUpdateBackgroundOffset({ y: 0 }, true)}
                              className="cursor-pointer text-muted-foreground select-none hover:text-foreground"
                            >
                              Move Up / Down
                            </span>
                            <span className="font-mono">{activeBackgroundOffset.y}%</span>
                          </div>
                          <Slider
                            min={-150}
                            max={150}
                            step={0.1}
                            value={[activeBackgroundOffset.y]}
                            onValueChange={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateBackgroundOffset({ y: Math.round(next * 10) / 10 })
                              }
                            }}
                            onValueCommitted={(vals) => {
                              const next = Array.isArray(vals) ? vals[0] : vals
                              if (typeof next === "number") {
                                handleUpdateBackgroundOffset({ y: Math.round(next * 10) / 10 }, true)
                              }
                            }}
                          />
                        </div>
                      </div>
                    )}
                    {selectedImage?.subjectLayerSrc &&
                      (result?.model === "ben2-cutout" ||
                        (adjustLayer === "subject" && selectedImage?.backgroundLayerSrc)) && (
                        <div className="flex flex-col gap-1.5">
                          {(selectedImage?.backgroundLayerSrc || result?.model === "ben2-cutout") &&
                            adjustLayer === "subject" && (
                            <div className="rounded-lg border bg-muted/20 p-2 space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-semibold text-muted-foreground">
                                  Subject Position
                                </span>
                                <div className="flex items-center gap-1">
                                  {canRevertMove && (
                                    <button
                                      type="button"
                                      onClick={handleRevertMove}
                                      title="Kembali ke posisi sebelum mulai geser"
                                      className="inline-flex h-5 items-center rounded border border-border/60 bg-background/60 px-1.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                                    >
                                      Revert
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={handleToggleMoveTool}
                                    title="Geser pakai mouse di kanvas atau tombol panah (Shift+Panah lebih cepat)"
                                    className={cn(
                                      "inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition",
                                      moveToolEnabled
                                        ? "border-primary bg-primary/20 text-primary"
                                        : "border-border/60 bg-background/60 text-muted-foreground hover:text-foreground"
                                    )}
                                  >
                                    <MoveIcon className="h-2.5 w-2.5" />
                                    {moveToolEnabled ? "Moving" : "Move"}
                                  </button>
                                </div>
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span
                                    title="Double-click to reset"
                                    onDoubleClick={() => handleUpdateSubjectOffset({ x: 0 }, true)}
                                    className="cursor-pointer text-muted-foreground select-none hover:text-foreground"
                                  >
                                    Move Left / Right
                                  </span>
                                  <span className="font-mono">{activeSubjectOffset.x}%</span>
                                </div>
                                <Slider
                                  min={-150}
                                  max={150}
                                  step={0.1}
                                  value={[activeSubjectOffset.x]}
                                  onValueChange={(vals) => {
                                    const next = Array.isArray(vals) ? vals[0] : vals
                                    if (typeof next === "number") {
                                      handleUpdateSubjectOffset({ x: Math.round(next * 10) / 10 })
                                    }
                                  }}
                                  onValueCommitted={(vals) => {
                                    const next = Array.isArray(vals) ? vals[0] : vals
                                    if (typeof next === "number") {
                                      handleUpdateSubjectOffset({ x: Math.round(next * 10) / 10 }, true)
                                    }
                                  }}
                                />
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span
                                    title="Double-click to reset"
                                    onDoubleClick={() => handleUpdateSubjectOffset({ y: 0 }, true)}
                                    className="cursor-pointer text-muted-foreground select-none hover:text-foreground"
                                  >
                                    Move Up / Down
                                  </span>
                                  <span className="font-mono">{activeSubjectOffset.y}%</span>
                                </div>
                                <Slider
                                  min={-150}
                                  max={150}
                                  step={0.1}
                                  value={[activeSubjectOffset.y]}
                                  onValueChange={(vals) => {
                                    const next = Array.isArray(vals) ? vals[0] : vals
                                    if (typeof next === "number") {
                                      handleUpdateSubjectOffset({ y: Math.round(next * 10) / 10 })
                                    }
                                  }}
                                  onValueCommitted={(vals) => {
                                    const next = Array.isArray(vals) ? vals[0] : vals
                                    if (typeof next === "number") {
                                      handleUpdateSubjectOffset({ y: Math.round(next * 10) / 10 }, true)
                                    }
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                  </FieldGroup>
                  )}
                  </div>
                </Section>
              </div>
            )}

            <div className={cn("flex flex-col gap-5 lg:hidden", sidebarTab !== "photos" && "hidden")}>
            <Section
              title="Photos"
              hint={uploads.length > 0 ? `${selectedUploads.length} selected · ${uploads.length}/${MAX_UPLOADS}` : `0 / ${MAX_UPLOADS}`}
            >
              <FieldGroup>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragEnter={handleReferenceDragEnter}
                  onDragLeave={handleReferenceDragLeave}
                  onDragOver={handleReferenceDragOver}
                  onDrop={handleReferenceDrop}
                  className={cn(
                    "studio-accent-card group flex h-14 w-full cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground",
                    isReferenceDropActive && "border-foreground/40 bg-muted/50 text-foreground"
                  )}
                >
                  <span className="font-medium">Click or drop photos</span>
                  <span className="text-[11px] text-muted-foreground">{text.referenceDropHint}</span>
                </button>
                <input
                  ref={fileInputRef}
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  className="sr-only"
                  multiple
                  type="file"
                  onChange={(event) => {
                    if (event.target.files) {
                      addUploads(event.target.files)
                      event.target.value = ""
                    }
                  }}
                />

                {inputUploadCount > 0 && (
                  <div className="flex flex-col gap-2">
                    {uploads.length > 1 && (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span>{workflow.selectHint}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUploadIds(uploads.map((upload) => upload.id))
                              setStartFresh(false)
                            }}
                            className="rounded border bg-muted/40 px-2 py-0.5 font-medium text-foreground transition-colors hover:bg-muted"
                          >
                            {workflow.selectAll}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUploadIds([])
                              setActiveUploadId(null)
                            }}
                            className="rounded border bg-muted/40 px-2 py-0.5 font-medium transition-colors hover:bg-muted hover:text-foreground"
                          >
                            {workflow.clearSelection}
                          </button>
                          {selectedUploadIds.length > 0 && (
                            <button
                              type="button"
                              title={`Delete ${selectedUploadIds.length} selected photo(s)`}
                              onClick={() => {
                                const selectedSet = new Set(selectedUploadIds)
                                const hasSelectedResult = selectedUploadIds.some((id) =>
                                  Boolean(resultsByRefId[id]?.images?.length)
                                )
                                const doDelete = () => {
                                  setUploads((current) =>
                                    current.filter((upload) => !selectedSet.has(upload.id))
                                  )
                                  setSelectedUploadIds([])
                                  setActiveUploadId((current) =>
                                    current && selectedSet.has(current) ? null : current
                                  )
                                }
                                if (!hasSelectedResult) {
                                  doDelete()
                                  return
                                }
                                toast(
                                  `Delete ${selectedUploadIds.length} selected photo${selectedUploadIds.length > 1 ? "s" : ""}?`,
                                  {
                                    description: "Some selected photos have generated results.",
                                    duration: Infinity,
                                    action: {
                                      label: "Delete",
                                      onClick: doDelete,
                                    },
                                    cancel: {
                                      label: "Cancel",
                                      onClick: () => {},
                                    },
                                  }
                                )
                              }}
                              className="ml-auto rounded border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-medium text-destructive transition-colors hover:bg-destructive/20"
                            >
                              Delete ({selectedUploadIds.length})
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-col gap-1.5">
                      {uploads.map((upload) => {
                        const isSelected = selectedUploadIds.includes(upload.id)
                        const isActivePreview = activePreviewUpload?.id === upload.id
                        const hasResult = Boolean(resultsByRefId[upload.id]?.images?.length)

                        return (
                          <div
                            key={upload.id}
                            className={cn(
                              "flex items-center gap-2 rounded-md border px-2.5 py-2 transition-colors",
                              isActivePreview
                                ? "border-primary bg-primary/5"
                                : "border-border bg-muted/20 opacity-80 hover:opacity-100"
                            )}
                          >
                            <button
                              type="button"
                              aria-label={workflow.toggleBatchAria.replace("{name}", upload.file.name)}
                              aria-pressed={isSelected}
                              onClick={() => toggleUploadSelection(upload.id)}
                              className={cn(
                                "inline-flex size-5 shrink-0 items-center justify-center rounded border transition-colors",
                                isSelected
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-muted-foreground/40 bg-background/60 text-transparent hover:border-foreground"
                              )}
                            >
                              <CheckIcon className="size-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={workflow.selectPhotoAria.replace("{name}", upload.file.name)}
                              aria-pressed={isSelected}
                              onClick={() => {
                                setActiveUploadId(upload.id)
                                setStartFresh(false)
                                setSelectedUploadIds((current) =>
                                  current.length > 1 ? current : [upload.id]
                                )
                                resetCanvasZoom()
                                setCanvasViewMode((current) => {
                                  if (current === "compare") {
                                    return "compare"
                                  }
                                  return resultsByRefId[upload.id]?.images?.length ? "result" : "original"
                                })
                              }}
                              className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left outline-none"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                {hasResult && (
                                  <span
                                    title="Sudah di-generate"
                                    className="size-1.5 shrink-0 rounded-full bg-emerald-500"
                                  />
                                )}
                                <span className="truncate text-xs font-medium text-foreground">
                                  {upload.file.name}
                                </span>
                              </span>
                              <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                                {formatBytes(upload.file.size)}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label={t(locale, "removeReferenceAria", { name: upload.file.name })}
                              onClick={() => {
                                if (!hasResult) {
                                  removeUpload(upload.id)
                                  return
                                }
                                toast(`Remove "${upload.file.name}"?`, {
                                  description: "This photo has generated results.",
                                  duration: Infinity,
                                  action: {
                                    label: "Remove",
                                    onClick: () => removeUpload(upload.id),
                                  },
                                  cancel: {
                                    label: "Cancel",
                                    onClick: () => {},
                                  },
                                })
                              }}
                              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                            >
                              <XIcon className="size-3.5" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </FieldGroup>
            </Section>
            </div>
          </div>

          <div className="sticky bottom-0 mt-auto flex flex-col gap-3 border-t bg-background/80 px-4 py-4 backdrop-blur-xl">
            <div className="flex flex-col gap-1.5">
              {selectedUploads.length > 1 && batchGeneratedCount > 0 && (
                <label className="flex items-start gap-2 text-[11px] leading-snug text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={skipGeneratedInBatch}
                    onChange={(event) => setSkipGeneratedInBatch(event.target.checked)}
                    className="mt-0.5 size-3.5 shrink-0 accent-primary"
                  />
                  <span>
                    <span className="font-medium text-foreground">
                      Skip already generated ({batchGeneratedCount})
                    </span>
                    <span className="block">
                      Only process ungenerated photos in this batch.
                    </span>
                  </span>
                </label>
              )}
              {!croppingOnly &&
                ((selectedUploads.length <= 1 && hasGeneratedImages) ||
                  (selectedUploads.length > 1 && !skipGeneratedInBatch && batchGeneratedCount > 0)) && (
                <label className="flex items-start gap-2 text-[11px] leading-snug text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={startFresh}
                    onChange={(event) => setStartFresh(event.target.checked)}
                    className="mt-0.5 size-3.5 shrink-0 accent-primary"
                  />
                  <span>
                    <span className="font-medium text-foreground">{workflow.startFresh}</span>
                    <span className="block">{workflow.startFreshHint}</span>
                  </span>
                </label>
              )}
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2">
                <label
                  htmlFor="cropping-only-toggle"
                  className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground select-none"
                >
                  <ScissorsIcon className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Cropping only</span>
                </label>
                <Switch
                  id="cropping-only-toggle"
                  checked={croppingOnly}
                  onCheckedChange={setCroppingOnly}
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="submit"
                size="lg"
                disabled={
                  isGenerating ||
                  isCroppingOnly ||
                  (croppingOnly && selectedUploads.length === 0 && !activePreviewUpload) ||
                  (selectedUploads.length > 1 && effectiveBatchRequestCount === 0)
                }
                className="studio-primary-button h-[52px] min-w-0 flex-1 justify-center rounded-lg text-base font-semibold tracking-tight"
              >
                <span
                  aria-hidden="true"
                  data-icon="inline-start"
                  className="relative grid size-4 place-items-center"
                >
                  <LoaderCircleIcon
                    className={cn(
                      "absolute transition-opacity",
                      isGenerating || isCroppingOnly ? "animate-spin opacity-100" : "opacity-0"
                    )}
                  />
                  {croppingOnly ? (
                    <ScissorsIcon
                      className={cn("transition-opacity", isCroppingOnly ? "opacity-0" : "opacity-100")}
                    />
                  ) : (
                    <PlayIcon
                      className={cn("transition-opacity", isGenerating ? "opacity-0" : "opacity-100")}
                    />
                  )}
                </span>
                {croppingOnly
                  ? isCroppingOnly
                    ? "Cropping..."
                    : "Only Cropping"
                  : isGenerating
                    ? text.generating
                    : continuesFromResult
                      ? workflow.continueGeneration
                      : text.generateImages}
                {batchRequestCount > 1 && (
                  <span className="ml-2 text-xs font-medium opacity-80">
                    ×{batchRequestCount}
                  </span>
                )}
              </Button>
              {(isGenerating || isCroppingOnly) && (
                <Button
                  type="button"
                  variant="destructive"
                  size="lg"
                  disabled={isStopping}
                  onClick={handleStopGeneration}
                  className="h-[52px] shrink-0 rounded-lg px-4 font-semibold"
                  title="Finish current photo, then stop remaining queue"
                >
                  <SquareIcon className="mr-1.5 size-3.5 fill-current" />
                  {isStopping ? "Stopping..." : "Stop"}
                </Button>
              )}
            </div>
            {selectedUploads.length > 1 && !skipGeneratedInBatch && batchGeneratedCount > 0 && (
              <p className="text-center text-[11px] leading-snug text-muted-foreground">
                {startFresh
                  ? "All selected photos will regenerate from their original photo."
                  : "Photos with existing results will generate from result unless Start fresh is checked."}
              </p>
            )}
            {(isGenerating || progress > 0) && (
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
                <span className="truncate">{generationStatus || text.generating}</span>
                <span className="shrink-0 font-mono tabular-nums">{progress}%</span>
              </div>
            )}
            <Progress
              value={progress}
              className={cn(
                "h-1.5 rounded-sm transition-opacity duration-300",
                isGenerating || progress > 0 ? "opacity-100" : "opacity-0"
              )}
            />
          </div>
        </form>

        <main className="studio-panel relative flex min-h-[480px] flex-col overflow-hidden rounded-lg backdrop-blur-xl lg:order-2 lg:min-h-0">
          <div className="studio-vignette pointer-events-none absolute inset-0" aria-hidden />
          <div className="relative flex min-h-16 flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-5 py-4 backdrop-blur">
            <div className="min-w-0">
              {hasLoadedResultCache && hasLoadedReferencesCache ? (
                displayReferencePreviews.length === 1 ? (
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {displayReferencePreviews[0].label}
                  </span>
                ) : displayReferencePreviews.length > 1 ? (
                  <span className="text-sm font-semibold text-foreground">
                    {displayReferencePreviews.length} files
                  </span>
                ) : null
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {hasLoadedResultCache &&
                hasLoadedReferencesCache &&
                (displayReferencePreviews.length > 0 || hasGeneratedImages) && (
                <>
                  {(
                    <div
                      aria-label="History controls"
                      className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 shadow-sm"
                    >
                      <button
                        type="button"
                        aria-label="Undo"
                        title="Undo (Ctrl+Z)"
                        disabled={!activeHistory || activeHistory.index <= 0 || isGenerating}
                        onClick={() => stepResultHistory(activeHistoryKey, -1)}
                        className="inline-flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <UndoIcon className="size-3.5" />
                      </button>
                      <span className="min-w-[34px] text-center font-mono text-[11px] text-muted-foreground">
                        {activeHistory ? `${activeHistory.index + 1}/${activeHistory.items.length}` : "0/0"}
                      </span>
                      <button
                        type="button"
                        aria-label="Redo"
                        title="Redo (Ctrl+Y)"
                        disabled={!activeHistory || activeHistory.index >= activeHistory.items.length - 1 || isGenerating}
                        onClick={() => stepResultHistory(activeHistoryKey, 1)}
                        className="inline-flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <RedoIcon className="size-3.5" />
                      </button>
                    </div>
                  )}
                  <div
                    aria-label="Zoom controls"
                    className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 shadow-sm"
                  >
                    <button
                      type="button"
                      aria-label="Zoom out"
                      title="Zoom out"
                      disabled={canvasZoom <= 1}
                      onClick={() => updateCanvasZoom(canvasZoom - 0.5)}
                      className={cn(
                        "inline-flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground",
                        canvasZoom <= 1 && "cursor-not-allowed opacity-40 hover:text-muted-foreground"
                      )}
                    >
                      <ZoomOutIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Reset zoom"
                      title="Reset zoom (100%)"
                      onClick={resetCanvasZoom}
                      className="min-w-[44px] rounded px-1.5 py-1 text-center font-mono text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                    >
                      {Math.round(canvasZoom * 100)}%
                    </button>
                    <button
                      type="button"
                      aria-label="Zoom in"
                      title="Zoom in"
                      disabled={canvasZoom >= 10}
                      onClick={() => updateCanvasZoom(canvasZoom + 0.5)}
                      className={cn(
                        "inline-flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground",
                        canvasZoom >= 10 && "cursor-not-allowed opacity-40 hover:text-muted-foreground"
                      )}
                    >
                      <ZoomInIcon className="size-3.5" />
                    </button>
                    {canvasZoom > 1 && (
                      <button
                        type="button"
                        aria-label="Reset pan and zoom"
                        title="Reset"
                        onClick={resetCanvasZoom}
                        className="inline-flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
                      >
                        <RotateCcwIcon className="size-3" />
                      </button>
                    )}
                  </div>

                  {selectedImage?.isDraft && (
                    <div
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300"
                      title={selectedImage.draftReason || "Subject composite failed — saved as draft"}
                    >
                      <span className="font-semibold">Draft</span>
                      <button
                        type="button"
                        disabled={isHarmonizing}
                        onClick={() => void handleRetryDraftComposite()}
                        className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/35 disabled:opacity-50"
                      >
                        Retry Subject
                      </button>
                    </div>
                  )}

                  <div
                    role="tablist"
                    aria-label="Canvas view mode"
                    className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 shadow-sm"
                  >
                    {(
                      [
                        { id: "original", label: "Original", disabled: displayReferencePreviews.length === 0 },
                        { id: "compare", label: "Compare", disabled: displayReferencePreviews.length === 0 && !hasGeneratedImages },
                        { id: "result", label: "Result", disabled: !hasGeneratedImages },
                      ] as const
                    ).map((tab) => {
                      const isActive = effectiveCanvasViewMode === tab.id

                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          disabled={tab.disabled}
                          onClick={() => {
                            setCanvasViewMode(tab.id)
                            if (tab.id !== effectiveCanvasViewMode) {
                              setRegionEditorTarget(null)
                            }
                          }}
                          className={cn(
                            "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                            isActive
                              ? "bg-primary text-primary-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground",
                            tab.disabled && "cursor-not-allowed opacity-40 hover:text-muted-foreground"
                          )}
                        >
                          {tab.label}
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          {isInlineEraserActive && <EdgeEraserToolbar eraser={inlineEraser} />}

          <div className={cn("relative flex min-h-0 flex-1 flex-col overflow-y-auto p-4", regionEditorTarget && "xl:pr-[372px]")}>
            {!hasLoadedResultCache || !hasLoadedReferencesCache ? (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                <LoaderCircleIcon className="size-6 animate-spin text-muted-foreground/60" />
              </div>
            ) : effectiveCanvasViewMode === "original" && displayReferencePreviews.length > 0 ? (
              <section className="flex min-h-0 flex-1 flex-col gap-3">
                <div
                  className={cn(
                    displayReferencePreviews.length === 1
                      ? "flex min-h-0 w-full flex-1 flex-col"
                      : "mx-auto grid w-full max-w-[1120px] gap-4 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]"
                  )}
                >
                  {displayReferencePreviews.map((item, index) => {
                    const isSingleOriginal = displayReferencePreviews.length === 1
                    return (
                    <article
                      key={item.id}
                      className={cn(
                        "flex flex-col overflow-hidden",
                        isSingleOriginal
                          ? "min-h-0 flex-1 border-0 bg-transparent shadow-none"
                          : "rounded-lg border bg-card shadow-[0_24px_70px_-50px_rgba(0,0,0,0.9)]"
                      )}
                    >
                      <div className={cn("relative flex min-h-0 flex-1", isSingleOriginal ? "bg-transparent" : "bg-background")}>
                        <ZoomableImage
                          alt={item.label}
                          containerFilter={isSingleOriginal && !result ? allCssFilter : undefined}
                          filter={isSingleOriginal && !result ? allCssFilter : undefined}
                          vignette={isSingleOriginal && !result ? allVignette : 0}
                          pan={canvasPan}
                          regionId={
                            isSingleOriginal && regionEditorTarget?.index === index
                              ? "region-target"
                              : undefined
                          }
                          src={item.url}
                          zoom={canvasZoom}
                          onPanChange={setCanvasPan}
                          onReset={resetCanvasZoom}
                          onZoomChange={updateCanvasZoom}
                        />
                        {!isSingleOriginal && (
                          <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-white shadow-lg backdrop-blur-md">
                            {`Original · ${String(index + 1).padStart(2, "0")}`}
                          </div>
                        )}
                      </div>
                      {displayReferencePreviews.length > 1 && (
                        <div className="flex items-center justify-between gap-2 border-t px-4 py-2 text-xs font-medium text-muted-foreground">
                          <span className="truncate">{item.label}</span>
                        </div>
                      )}
                    </article>
                    )
                  })}
                </div>
              </section>
            ) : effectiveCanvasViewMode === "compare" && (displayReferencePreviews.length > 0 || hasGeneratedImages) ? (
              <section className="flex min-h-0 flex-1 flex-col gap-4">
                {Array.from(
                  { length: Math.max(displayReferencePreviews.length, result?.images.length ?? 0) },
                  (_, index) => {
                    const beforeItem = displayReferencePreviews[index] ?? displayReferencePreviews[0]
                    const matchedResponse = beforeItem ? resultsByRefId[beforeItem.id] : result
                    const afterImage = matchedResponse?.images[0] ?? (displayReferencePreviews.length === 0 ? result?.images[index] : undefined)
                    const afterResponse = matchedResponse ?? result
                    const isSinglePair = Math.max(displayReferencePreviews.length, result?.images.length ?? 0) === 1

                    return (
                      <div
                        key={`${beforeItem?.id ?? "before"}-${index}`}
                        className={cn(
                          "grid gap-4 md:grid-cols-2",
                          isSinglePair
                            ? "min-h-0 flex-1 border-0 bg-transparent p-0"
                            : "rounded-lg border bg-card/50 p-3"
                        )}
                      >
                        <article
                          className={cn(
                            "flex min-h-0 flex-col overflow-hidden",
                            isSinglePair ? "border-0 bg-transparent" : "rounded-lg border bg-card"
                          )}
                        >
                          <div className={cn("relative flex min-h-0 flex-1", isSinglePair ? "bg-transparent" : "bg-background")}>
                            {beforeItem ? (
                              <ZoomableImage
                                alt={beforeItem.label}
                                fitTransform={afterImage?.subjectFit}
                                pan={canvasPan}
                                src={beforeItem.url}
                                zoom={canvasZoom}
                                onPanChange={setCanvasPan}
                                onReset={resetCanvasZoom}
                                onZoomChange={updateCanvasZoom}
                              />
                            ) : (
                              <div className="flex min-h-[260px] flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
                                No original selected
                              </div>
                            )}
                          </div>
                          {!isSinglePair && (
                            <div className="flex h-11 shrink-0 items-center border-t px-4 text-xs text-muted-foreground">
                              <span className="block truncate">{beforeItem?.label ?? "Original"}</span>
                            </div>
                          )}
                        </article>

                        <article
                          className={cn(
                            "flex min-h-0 flex-col overflow-hidden",
                            isSinglePair ? "border-0 bg-transparent" : "rounded-lg border bg-card"
                          )}
                        >
                          <div className={cn("relative flex min-h-0 flex-1", isSinglePair ? "bg-transparent" : "bg-background")}>
                            {afterImage && afterResponse ? (
                              <ZoomableImage
                                  alt={`${text.generateImages} ${index + 1}`}
                                  containerFilter={allCssFilter}
                                  backgroundVignette={
                                    afterImage.backgroundLayerSrc &&
                                    afterImage.subjectLayerSrc &&
                                    showBackgroundLayer
                                      ? backgroundVignette
                                      : 0
                                  }
                                  vignette={allVignette}
                                  filter={
                                    afterImage.backgroundLayerSrc &&
                                    afterImage.subjectLayerSrc &&
                                    (subjectCssFilter ||
                                      backgroundCssFilter ||
                                      backgroundVignette > 0 ||
 shadowLayered ||
                                      hasSubjectOffset ||
                                      hasBackgroundOffset ||
                                      !showSubjectLayer ||
                                      !showShadowLayer ||
                                      !showBackgroundLayer)
                                      ? backgroundCssFilter
                                      : allCssFilter
                                  }
                                  hideBase={Boolean(
                                    (afterImage.backgroundLayerSrc &&
                                      afterImage.subjectLayerSrc &&
                                      !showBackgroundLayer) ||
                                      (!afterImage.backgroundLayerSrc &&
                                        afterImage.subjectLayerSrc &&
                                        !showSubjectLayer)
                                  )}
                                  showCheckerboard={afterResponse.model === "ben2-cutout"}
                                  originalUnderlaySrc={
                                    showOriginalUnderlay ? activePreviewUpload?.url : undefined
                                  }
                                  shadowSrc={
                                    afterImage.subjectLayerSrc &&
                                    afterImage.shadowLayerSrc &&
                                    showShadowLayer &&
                                    (!afterImage.backgroundLayerSrc ||
                                      subjectCssFilter ||
                                      backgroundCssFilter ||
                                      backgroundVignette > 0 ||
                                      shadowLayered ||
                                      hasSubjectOffset ||
                                      hasBackgroundOffset ||
                                      !showSubjectLayer ||
                                      !showBackgroundLayer)
                                      ? (afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                          ? activeShadowPreviewSrc
                                          : afterImage.shadowLayerSrc)
                                      : undefined
                                  }
                                  shadowOpacity={
                                    (afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? activeShadowSettings.opacity
                                      : (afterImage.shadowSettings?.opacity ?? DEFAULT_SHADOW_SETTINGS.opacity)) / 100
                                  }
                                  shadowOffsetX={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? (activeShadowSettings.offsetX ?? 0)
                                      : (afterImage.shadowSettings?.offsetX ?? 0)
                                  }
                                  shadowOffsetY={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? (activeShadowSettings.offsetY ?? 0)
                                      : (afterImage.shadowSettings?.offsetY ?? 0)
                                  }
                                  overlayFilter={subjectCssFilter}
                                  overlayOffsetX={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? activeSubjectOffset.x
                                      : (afterImage.subjectOffset?.x ?? 0)
                                  }
                                  overlayOffsetY={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? activeSubjectOffset.y
                                      : (afterImage.subjectOffset?.y ?? 0)
                                  }
                                  backgroundOffsetX={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? activeBackgroundOffset.x
                                      : (afterImage.backgroundOffset?.x ?? 0)
                                  }
                                  backgroundOffsetY={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? activeBackgroundOffset.y
                                      : (afterImage.backgroundOffset?.y ?? 0)
                                  }
                                  overlaySrc={
                                    afterImage.backgroundLayerSrc &&
                                    afterImage.subjectLayerSrc &&
                                    showSubjectLayer &&
                                    (subjectCssFilter ||
                                      backgroundCssFilter ||
                                      backgroundVignette > 0 ||
 shadowLayered ||
                                      hasSubjectOffset ||
                                      hasBackgroundOffset ||
                                      !showShadowLayer ||
                                      !showBackgroundLayer)
                                      ? afterImage.subjectLayerSrc
                                      : undefined
                                  }
                                  extraLayers={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? activeExtraLayers
                                      : afterImage.extraLayers
                                  }
                                  layerOrder={afterImage.layerOrder}
                                  eraser={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? inlineEraser.binding
                                      : null
                                  }
                                  moveLayer={
                                    afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? moveLayerBinding
                                      : null
                                  }
                                  pan={canvasPan}
                                  src={
                                    afterImage.backgroundLayerSrc &&
                                    afterImage.subjectLayerSrc &&
                                    (subjectCssFilter ||
                                      backgroundCssFilter ||
                                      backgroundVignette > 0 ||
                                      shadowLayered ||
                                      hasSubjectOffset ||
                                      hasBackgroundOffset ||
                                      Boolean(afterImage.extraLayers?.some((l) => l.visible)) ||
                                      Boolean(afterImage.layerOrder?.length) ||
                                      !showSubjectLayer ||
                                      !showShadowLayer ||
                                      !showBackgroundLayer ||
                                      (afterImage.subjectLayerSrc === selectedImage?.subjectLayerSrc &&
                                        Boolean(inlineEraser.binding?.active)))
                                      ? afterImage.backgroundLayerSrc
                                      : (afterImage.backgroundLayerSrc ? afterImage.src : (afterImage.subjectLayerSrc || afterImage.src))
                                  }
                                  zoom={canvasZoom}
                                  onPanChange={setCanvasPan}
                                  onReset={resetCanvasZoom}
                                  onZoomChange={updateCanvasZoom}
                                />
                            ) : (
                              <div className="flex min-h-[260px] flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
                                {isGenerating ? text.generating : "Not generated yet"}
                              </div>
                            )}
                          </div>
                          {!isSinglePair && (
                            <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-t px-4 text-xs text-muted-foreground">
                              <span>
                                {afterResponse ? `${afterResponse.outputFormat.toUpperCase()} · ${afterResponse.size}` : "Result"}
                              </span>
                              {afterImage && afterResponse && (
                                <a
                                  className={cn(
                                    buttonVariants({ size: "sm", variant: "outline" }),
                                    "h-7 rounded-md bg-muted/40 px-2.5 text-xs font-semibold"
                                  )}
                                  download={`fci-${index + 1}.${afterResponse.outputFormat}`}
                                  href={afterImage.src}
                                >
                                  <ArrowDownToLineIcon data-icon="inline-start" />
                                  {text.save}
                                </a>
                              )}
                            </div>
                          )}
                        </article>
                      </div>
                    )
                  }
                )}
              </section>
            ) : result?.images.length ? (
              <section className="flex min-h-0 flex-1 flex-col gap-3">
                  <div
                    className={cn(
                      result.images.length === 1
                        ? "flex min-h-0 w-full flex-1 flex-col"
                        : "mx-auto grid w-full max-w-[1120px] gap-5 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]"
                    )}
                  >
                    {result.images.map((image, index) => {
                      const isSelected = index === selectedImageIndex
                      const isSingleResult = result.images.length === 1

                      return (
                        <article
                          key={`result-image-${index}`}
                          className={cn(
                            "group relative flex flex-col transition-colors duration-200",
                            isSingleResult
                              ? "min-h-0 flex-1 border-0 bg-transparent shadow-none"
                              : cn(
                                  "rounded-lg border bg-card shadow-[0_24px_70px_-50px_rgba(0,0,0,0.9)]",
                                  isSelected
                                    ? "border-primary bg-primary/5 ring-[3px] ring-primary/15"
                                    : "border-border opacity-90 hover:border-foreground/30 hover:opacity-100"
                                )
                          )}
                        >
                          {isSelected && !isSingleResult && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 z-10 rounded-lg ring-1 ring-inset ring-primary"
                            />
                          )}
                          <div
                            onClick={() => setSelectedImageIndex(index)}
                            className={cn(
                              "relative flex overflow-hidden",
                              isSingleResult
                                ? "min-h-0 flex-1 bg-transparent"
                                : "aspect-square rounded-t-lg bg-background"
                            )}
                          >
                            <ZoomableImage
                              alt={`${text.generateImages} ${index + 1}`}
                              containerFilter={allCssFilter}
                              backgroundVignette={
                                image.backgroundLayerSrc &&
                                image.subjectLayerSrc &&
                                showBackgroundLayer
                                  ? backgroundVignette
                                  : 0
                              }
                              vignette={allVignette}
                              filter={
                                image.backgroundLayerSrc &&
                                image.subjectLayerSrc &&
                                (subjectCssFilter ||
                                  backgroundCssFilter ||
                                  backgroundVignette > 0 ||
 shadowLayered ||
                                      hasSubjectOffset ||
                                      hasBackgroundOffset ||
                                  !showSubjectLayer ||
                                  !showShadowLayer ||
                                  !showBackgroundLayer)
                                  ? backgroundCssFilter
                                  : allCssFilter
                              }
                              hideBase={Boolean(
                                (image.backgroundLayerSrc &&
                                  image.subjectLayerSrc &&
                                  !showBackgroundLayer) ||
                                  (!image.backgroundLayerSrc &&
                                    image.subjectLayerSrc &&
                                    !showSubjectLayer)
                              )}
                              showCheckerboard={result.model === "ben2-cutout"}
                              originalUnderlaySrc={
                                showOriginalUnderlay ? activePreviewUpload?.url : undefined
                              }
                              shadowSrc={
                                image.subjectLayerSrc &&
                                image.shadowLayerSrc &&
                                showShadowLayer &&
                                (!image.backgroundLayerSrc ||
                                  subjectCssFilter ||
                                  backgroundCssFilter ||
                                  backgroundVignette > 0 ||
                                  shadowLayered ||
                                  hasSubjectOffset ||
                                  hasBackgroundOffset ||
                                  !showSubjectLayer ||
                                  !showBackgroundLayer)
                                  ? (image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                      ? activeShadowPreviewSrc
                                      : image.shadowLayerSrc)
                                  : undefined
                              }
                              shadowOpacity={
                                (image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? activeShadowSettings.opacity
                                  : (image.shadowSettings?.opacity ?? DEFAULT_SHADOW_SETTINGS.opacity)) / 100
                              }
                              shadowOffsetX={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? (activeShadowSettings.offsetX ?? 0)
                                  : (image.shadowSettings?.offsetX ?? 0)
                              }
                              shadowOffsetY={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? (activeShadowSettings.offsetY ?? 0)
                                  : (image.shadowSettings?.offsetY ?? 0)
                              }
                              overlayFilter={subjectCssFilter}
                              overlayOffsetX={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? activeSubjectOffset.x
                                  : (image.subjectOffset?.x ?? 0)
                              }
                              overlayOffsetY={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? activeSubjectOffset.y
                                  : (image.subjectOffset?.y ?? 0)
                              }
                              backgroundOffsetX={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? activeBackgroundOffset.x
                                  : (image.backgroundOffset?.x ?? 0)
                              }
                              backgroundOffsetY={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? activeBackgroundOffset.y
                                  : (image.backgroundOffset?.y ?? 0)
                              }
                              overlaySrc={
                                image.backgroundLayerSrc &&
                                image.subjectLayerSrc &&
                                showSubjectLayer &&
                                (subjectCssFilter ||
                                  backgroundCssFilter ||
                                  backgroundVignette > 0 ||
 shadowLayered ||
                                      hasSubjectOffset ||
                                      hasBackgroundOffset ||
                                  !showShadowLayer ||
                                  !showBackgroundLayer)
                                  ? image.subjectLayerSrc
                                  : undefined
                              }
                              extraLayers={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? activeExtraLayers
                                  : image.extraLayers
                              }
                              layerOrder={image.layerOrder}
                              eraser={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? inlineEraser.binding
                                  : null
                              }
                              moveLayer={
                                image.subjectLayerSrc === selectedImage?.subjectLayerSrc
                                  ? moveLayerBinding
                                  : null
                              }
                              pan={canvasPan}
                              regionId={
                                regionEditorTarget?.index === index ? "region-target" : undefined
                              }
                              src={
                                image.backgroundLayerSrc &&
                                image.subjectLayerSrc &&
                                (subjectCssFilter ||
                                  backgroundCssFilter ||
                                  backgroundVignette > 0 ||
                                  shadowLayered ||
                                  hasSubjectOffset ||
                                  Boolean(image.extraLayers?.some((l) => l.visible)) ||
                                  Boolean(image.layerOrder?.length) ||
                                  !showSubjectLayer ||
                                  !showBackgroundLayer ||
                                  (image.subjectLayerSrc === selectedImage?.subjectLayerSrc &&
                                    Boolean(inlineEraser.binding?.active)))
                                  ? image.backgroundLayerSrc
                                  : (image.backgroundLayerSrc ? image.src : (image.subjectLayerSrc || image.src))
                              }
                              zoom={canvasZoom}
                              onPanChange={setCanvasPan}
                              onReset={resetCanvasZoom}
                              onZoomChange={updateCanvasZoom}
                            />
                            {!isSingleResult && (
                              <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-background/80 px-2.5 py-1 text-xs font-semibold text-foreground shadow-sm backdrop-blur">
                                {String(index + 1).padStart(2, "0")}
                              </div>
                            )}
                            {isSelected && !isSingleResult && (
                              <Badge className="pointer-events-none absolute right-3 top-3 rounded-md px-3 py-1.5 text-[11px] shadow-xl ring-1 ring-background/70">
                                <CheckCircle2Icon data-icon="inline-start" />
                                {workflow.selected}
                              </Badge>
                            )}
                          </div>

                          {!isSingleResult && (
                          <div className="flex flex-col gap-3 border-t px-4 py-3">
                            {!isSingleResult && (
                              <div className="flex items-center justify-between gap-3">
                                <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">
                                  {result.outputFormat.toUpperCase()} · {result.size}
                                </span>
                                {image.revisedPrompt && (
                                  <Badge variant="outline" className="rounded-md bg-muted/40 text-[10px]">
                                    <SparklesIcon data-icon="inline-start" />
                                    prompt
                                  </Badge>
                                )}
                              </div>
                            )}
                            <div className={cn("flex items-center gap-1.5", !isSingleResult && "flex-wrap gap-2")}>
                              <a
                                className={cn(
                                  buttonVariants({ size: "sm", variant: isSingleResult ? "ghost" : "outline" }),
                                  isSingleResult
                                    ? "h-8 rounded-full px-3 text-xs font-semibold hover:bg-white/10"
                                    : "h-9 min-w-[6rem] flex-1 rounded-md bg-muted/40 px-3 text-xs font-semibold"
                                )}
                                download={`fci-${index + 1}.${result.outputFormat}`}
                                href={image.src}
                              >
                                <ArrowDownToLineIcon data-icon="inline-start" />
                                {text.save}
                              </a>
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="outline"
                                aria-label={regionEditCopy.open}
                                title={regionEditCopy.open}
                                className="h-9 w-9 rounded-md bg-muted/40"
                                onClick={() => setRegionEditorTarget({ image, index })}
                              >
                                <LassoSelectIcon className="size-4" />
                              </Button>
                              <div className="relative">
                                <Button
                                  type="button"
                                  size="icon-sm"
                                  variant="outline"
                                  aria-label={workflow.recipesTitle}
                                  aria-expanded={openCreativeMenuIndex === index}
                                  aria-haspopup="menu"
                                  title={workflow.recipesTitle}
                                  className="h-9 w-9 rounded-md bg-muted/40"
                                  onClick={() => setOpenCreativeMenuIndex((current) => current === index ? null : index)}
                                >
                                  <SettingsIcon className="size-4" />
                                </Button>
                                {openCreativeMenuIndex === index ? (
                                  <>
                                    <div
                                      aria-hidden="true"
                                      className="fixed inset-0 z-30"
                                      onClick={() => setOpenCreativeMenuIndex(null)}
                                    />
                                    <div
                                      role="menu"
                                      aria-label={workflow.recipesTitle}
                                      className="studio-panel absolute right-0 bottom-full z-40 mb-2 w-[min(86vw,300px)] rounded-xl border bg-background/95 p-2 shadow-2xl backdrop-blur-xl"
                                    >
                                      <div className="flex items-center gap-2 border-b px-2 py-1.5 text-xs font-semibold text-foreground">
                                        <Layers3Icon className="size-3.5 text-primary" />
                                        <span>{workflow.recipesTitle}</span>
                                      </div>
                                      <p className="px-2 pt-1.5 text-[10px] leading-snug text-muted-foreground">
                                        {workflow.recipesHint}
                                      </p>
                                      <div className="mt-1.5 flex flex-col gap-1">
                                        {remixRecipeItems.map((item) => {
                                          const recipe = workflow.recipes[item.id]
                                          const Icon = item.icon

                                          return (
                                            <button
                                              key={item.id}
                                              type="button"
                                              role="menuitem"
                                              onClick={() => {
                                                setOpenCreativeMenuIndex(null)
                                                setSelectedImageIndex(index)
                                                applyRecipe(item.id)
                                              }}
                                              className="flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted"
                                            >
                                              <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                                              <div className="min-w-0 flex-1">
                                                <span className="block text-xs font-semibold text-foreground">
                                                  {recipe.title}
                                                </span>
                                                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                                                  {recipe.description}
                                                </p>
                                              </div>
                                            </button>
                                          )
                                        })}
                                      </div>
                                      <Separator className="my-1.5" />
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          setOpenCreativeMenuIndex(null)
                                          void copyPromptToClipboard(image.revisedPrompt || prompt)
                                        }}
                                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted"
                                      >
                                        <CopyPlusIcon className="size-3.5 text-muted-foreground" />
                                        <span>{workflow.copyPrompt}</span>
                                      </button>
                                    </div>
                                  </>
                                ) : null}
                              </div>
                            </div>
                          </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                </section>
            ) : (
              <EmptyCanvas isCjk={isCjk} text={text} />
            )}

            {regionEditorTarget &&
              (effectiveCanvasViewMode === "result" ||
                effectiveCanvasViewMode === "original") && (() => {
                const rImg = regionEditorTarget.image as StudioResponse["images"][number]
                const hasLayered = Boolean(rImg.backgroundLayerSrc && rImg.subjectLayerSrc)
                const targetLayers: Array<{ id: string; label: string }> = hasLayered
                  ? [
                      { id: "background", label: rImg.layerNames?.background || "Background" },
                      { id: "subject", label: rImg.layerNames?.subject || "Subject" },
                      ...(rImg.shadowLayerSrc
                        ? [{ id: "shadow", label: rImg.layerNames?.shadow || "Shadow" }]
                        : []),
                      ...(rImg.extraLayers ?? []).map((l) => ({
                        id: `extra:${l.id}`,
                        label: l.name,
                      })),
                    ]
                  : rImg.subjectLayerSrc
                    ? [
                        { id: "subject", label: rImg.layerNames?.subject || "Subject" },
                        ...(rImg.extraLayers ?? []).map((l) => ({
                          id: `extra:${l.id}`,
                          label: l.name,
                        })),
                      ]
                    : [{
                        id: "all",
                        label: effectiveCanvasViewMode === "original" ? "Original" : "Result",
                      }]
                const initialTargetLayer = targetLayers.some((t) => t.id === adjustLayer)
                  ? adjustLayer
                  : targetLayers[0]?.id
                return (
                  <Suspense fallback={null}>
                    <RegionEditor
                      imageLabel={`${text.generateImages} ${regionEditorTarget.index + 1}`}
                      imageSelector={'img[data-region-id="region-target"]'}
                      locale={locale}
                      zoom={canvasZoom}
                      targetLayers={targetLayers}
                      initialTargetLayer={initialTargetLayer}
                      onZoomChange={updateCanvasZoom}
                      onApply={handleRegionEdit}
                      onClose={() => setRegionEditorTarget(null)}
                    />
                  </Suspense>
                )
              })()}
          </div>

          {(result ||
            (effectiveCanvasViewMode === "original" &&
              displayReferencePreviews.length === 1)) && (
            <div className="relative z-40 flex min-h-11 items-center border-t bg-background/70 px-5 py-1.5 backdrop-blur">
              <div className="flex w-full flex-wrap items-center justify-between gap-x-5 gap-y-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  {!result && displayReferencePreviews.length === 1 && originalImageSize && (
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-muted-foreground">{text.summarySize}:</span>
                      <span className="font-mono font-medium text-foreground">{originalImageSize}</span>
                    </div>
                  )}
                  {result &&
                    [
                      [text.summarySize, actualImageSize || result.size],
                      [text.summaryQuality, qualityLabelByValue[result.quality] || result.quality],
                      [text.summaryFormat, result.outputFormat.toUpperCase()],
                      ["cost", formatGenerationCost(result.usage)],
                    ].map(([key, value]) => (
                      <div key={key} className="flex items-baseline gap-1.5">
                        <span className="text-muted-foreground">{key}:</span>
                        <span className="font-mono font-medium text-foreground">{value}</span>
                      </div>
                    ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedImage &&
                    result &&
                    (effectiveCanvasViewMode === "result" ||
                      effectiveCanvasViewMode === "compare") && (
                      <>
                        <div className="relative">
                          <Button
                            type="button"
                            size="sm"
                            variant={isSaveMenuOpen ? "default" : "outline"}
                            aria-pressed={isSaveMenuOpen}
                            disabled={isExportingPsd}
                            className={cn(
                              "h-7 rounded-md px-2.5 text-xs font-semibold",
                              !isSaveMenuOpen && "bg-muted/40"
                            )}
                            onClick={() => {
                              setRegionEditorTarget(null)
                              setIsSaveMenuOpen((open) => !open)
                            }}
                          >
                            <ArrowDownToLineIcon data-icon="inline-start" />
                            {isExportingPsd ? "Saving..." : text.save}
                          </Button>
                        </div>
                      </>
                    )}
                  {(effectiveCanvasViewMode === "result" ||
                    (effectiveCanvasViewMode === "original" &&
                      !result &&
                      displayReferencePreviews.length === 1)) && (
                    <Button
                      type="button"
                      size="sm"
                      variant={regionEditorTarget ? "default" : "outline"}
                      aria-label={regionEditCopy.open}
                      aria-pressed={Boolean(regionEditorTarget)}
                      title={regionEditCopy.open}
                      className={cn(
                        "relative z-40 h-7 rounded-md px-2.5 text-xs font-semibold",
                        !regionEditorTarget && "bg-muted/40"
                      )}
                      onClick={() => {
                        setIsSaveMenuOpen(false)
                        const targetImg =
                          effectiveCanvasViewMode === "original" &&
                          displayReferencePreviews[0]
                            ? { src: displayReferencePreviews[0].url }
                            : selectedImage
                        if (!targetImg) return
                        setRegionEditorTarget((current) =>
                          current
                            ? null
                            : {
                                image: targetImg,
                                index:
                                  effectiveCanvasViewMode === "original"
                                    ? 0
                                    : selectedImageIndex,
                              }
                        )
                      }}
                    >
                      <LassoSelectIcon data-icon="inline-start" />
                      Region
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
      )}

      {confirmDeletePreset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Delete preset confirmation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setConfirmDeletePreset(null)}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="studio-panel w-full max-w-sm rounded-xl border bg-background p-5 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-foreground">Delete preset</span>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setConfirmDeletePreset(null)}
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Delete preset <span className="font-semibold text-foreground">&ldquo;{confirmDeletePreset.name}&rdquo;</span>? This action cannot be undone.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConfirmDeletePreset(null)}
                className="h-8 text-xs font-semibold"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => {
                  setCustomPresets((current) =>
                    current.filter((p) => p.id !== confirmDeletePreset.id)
                  )
                  setConfirmDeletePreset(null)
                }}
                className="h-8 text-xs font-semibold"
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {isSaveMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Export options"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setIsSaveMenuOpen(false)}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="studio-panel w-full max-w-md rounded-xl border bg-background p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-foreground">
                Export
              </span>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setIsSaveMenuOpen(false)}
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-4" />
              </button>
            </div>

            <div className="mb-3 flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Save to
              </span>
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-2.5 py-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <FolderOpenIcon className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate font-medium text-foreground">
                    {saveDirectoryHandle
                      ? saveDirectoryHandle.name
                      : "Downloads (default)"}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {saveDirectoryHandle && (
                    <button
                      type="button"
                      onClick={() => setSaveDirectoryHandle(null)}
                      className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      Reset
                    </button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleChooseSaveFolder()}
                    className="h-6 px-2 text-[11px]"
                  >
                    Choose
                  </Button>
                </div>
              </div>
            </div>

            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Format
            </div>
            <div className="flex flex-col gap-1">
              {(
                [
                  { id: "jpeg", label: "JPEG" },
                  { id: "png", label: "PNG" },
                  { id: "webp", label: "WEBP" },
                  { id: "psd", label: "PSD (Layers)" },
                ] as const
              ).map((fmt) => (
                <label
                  key={fmt.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted"
                >
                  <input
                    type="checkbox"
                    checked={saveFormats[fmt.id]}
                    onChange={(e) =>
                      setSaveFormats((prev) => ({
                        ...prev,
                        [fmt.id]: e.target.checked,
                      }))
                    }
                    className="size-3.5 rounded border-border accent-primary"
                  />
                  <span>{fmt.label}</span>
                </label>
              ))}
            </div>
            <div
              className={cn(
                "mt-3.5 grid gap-2",
                saveBatchItems.length > 1 ? "grid-cols-2" : "grid-cols-1"
              )}
            >
              <Button
                type="button"
                size="sm"
                disabled={
                  isExportingPsd ||
                  !Object.values(saveFormats).some(Boolean)
                }
                onClick={() => void handleDownloadSelectedFormats()}
                className="h-8 w-full text-xs font-semibold"
              >
                {text.save}
              </Button>
              {saveBatchItems.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    isExportingPsd ||
                    !Object.values(saveFormats).some(Boolean)
                  }
                  onClick={() => void handleSaveAllResults()}
                  className="h-8 w-full text-xs font-semibold"
                >
                  {selectedUploads.length > 1
                    ? `Save selected (${saveBatchItems.length})`
                    : `Save all (${saveBatchItems.length})`}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

function EmptyCanvas({
  isCjk,
  text,
}: {
  isCjk: boolean
  text: StudioMessages
}) {
  return (
    <div className="relative flex h-full min-h-[66vh] flex-col overflow-hidden rounded-lg border bg-background/40">
      <Empty className="min-h-[520px] flex-1 border-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.035),transparent_42%)]">
        <EmptyHeader>
          <EmptyTitle className="font-sans text-xl font-semibold tracking-tight text-foreground">
            {text.readyForNextConcept}
          </EmptyTitle>
          <EmptyDescription className={cn("max-w-md text-sm leading-relaxed", isCjk && "leading-6")}>
            {text.idleDescription}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  )
}

function Section({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex items-baseline justify-between">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        </div>
        {hint && (
          <span className="font-mono text-[11px] font-medium text-muted-foreground">
            {hint}
          </span>
        )}
      </div>
      <Separator />
      {children}
    </section>
  )
}

const MAX_PREDECODED_IMAGES =
  typeof navigator !== "undefined" &&
  "deviceMemory" in navigator &&
  typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === "number" &&
  ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 8
    ? 2
    : 3
const predecodedImageCache = new Map<string, HTMLImageElement>()
const MAX_PREVIEW_PROXIES = 8
const previewProxyCache = new Map<string, string>()
const previewProxyInflight = new Map<string, Promise<string>>()

function buildLightweightPreviewUrl(src: string): Promise<string> {
  const cached = previewProxyCache.get(src)
  if (cached) {
    previewProxyCache.delete(src)
    previewProxyCache.set(src, cached)
    return Promise.resolve(cached)
  }
  const existing = previewProxyInflight.get(src)
  if (existing) return existing
  const promise = (async () => {
    try {
      const res = await fetch(src)
      if (!res.ok) return src
      const blob = await res.blob()
      const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" })
      const maxDim = Math.max(bmp.width, bmp.height)
      if (maxDim <= 1800) {
        bmp.close()
        previewProxyCache.set(src, src)
        return src
      }
      const scale = 1800 / maxDim
      const pw = Math.max(1, Math.round(bmp.width * scale))
      const ph = Math.max(1, Math.round(bmp.height * scale))
      const canvas = new OffscreenCanvas(pw, ph)
      try {
        const ctx = canvas.getContext("2d")
        if (!ctx) return src
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = "high"
        ctx.drawImage(bmp, 0, 0, pw, ph)
        const outBlob = await canvas.convertToBlob({ type: "image/webp", quality: 0.9 })
        const proxyUrl = URL.createObjectURL(outBlob)
        if (previewProxyCache.size >= MAX_PREVIEW_PROXIES) {
          const oldestKey = previewProxyCache.keys().next().value
          if (oldestKey) {
            const oldestVal = previewProxyCache.get(oldestKey)
            previewProxyCache.delete(oldestKey)
            if (oldestVal && oldestVal !== oldestKey && oldestVal.startsWith("blob:")) {
              URL.revokeObjectURL(oldestVal)
            }
          }
        }
        previewProxyCache.set(src, proxyUrl)
        return proxyUrl
      } finally {
        bmp.close()
        canvas.width = 0
        canvas.height = 0
      }
    } catch {
      return src
    } finally {
      previewProxyInflight.delete(src)
    }
  })()
  previewProxyInflight.set(src, promise)
  return promise
}

function usePreviewImageSrc(src: string | undefined): string | undefined {
  const [proxySrc, setProxySrc] = useState<string | undefined>(() =>
    src ? (previewProxyCache.get(src) ?? src) : undefined
  )
  useEffect(() => {
    if (!src || previewProxyCache.has(src)) return
    let cancelled = false
    void buildLightweightPreviewUrl(src).then((resolved) => {
      if (!cancelled) setProxySrc(resolved)
    })
    return () => {
      cancelled = true
    }
  }, [src])
  if (!src) return undefined
  return previewProxyCache.get(src) ?? proxySrc ?? src
}

function predecodeImageUrl(src: string | undefined, onDone?: () => void) {
  if (!src) return
  const existing = predecodedImageCache.get(src)
  if (existing) {
    predecodedImageCache.delete(src)
    predecodedImageCache.set(src, existing)
    onDone?.()
    return
  }
  const img = new window.Image()
  img.src = src
  const commit = () => {
    if (predecodedImageCache.size >= MAX_PREDECODED_IMAGES) {
      const oldest = predecodedImageCache.keys().next().value
      if (oldest) {
        const oldImg = predecodedImageCache.get(oldest)
        predecodedImageCache.delete(oldest)
        if (oldImg) oldImg.src = ""
      }
    }
    predecodedImageCache.set(src, img)
    onDone?.()
  }
  if (typeof img.decode === "function") {
    img.decode().then(commit, commit)
  } else {
    img.onload = commit
    img.onerror = commit
  }
}

function useDecodedImageSrc(src: string | undefined): string | undefined {
  const [decodedSrc, setDecodedSrc] = useState(src)

  useEffect(() => {
    if (!src || predecodedImageCache.has(src)) return
    let cancelled = false
    predecodeImageUrl(src, () => {
      if (!cancelled) setDecodedSrc(src)
    })
    return () => {
      cancelled = true
    }
  }, [src])

  if (!src) return undefined
  if (predecodedImageCache.has(src)) return src
  return decodedSrc ?? src
}

const ZoomableImage = memo(function ZoomableImage({
  src,
  alt,
  zoom,
  pan,
  regionId,
  filter,
  fitTransform,
  hideBase,
  originalUnderlaySrc,
  showCheckerboard,
  shadowSrc,
  shadowOpacity = 0.58,
  shadowOffsetX = 0,
  shadowOffsetY = 0,
  overlaySrc,
  overlayFilter,
  overlayOffsetX = 0,
  overlayOffsetY = 0,
  backgroundOffsetX = 0,
  backgroundOffsetY = 0,
  containerFilter,
  backgroundVignette,
  vignette,
  extraLayers,
  layerOrder,
  eraser,
  moveLayer,
  onZoomChange,
  onPanChange,
  onReset,
}: {
  src: string
  alt: string
  zoom: number
  pan: { x: number; y: number }
  regionId?: string
  filter?: string
  fitTransform?: ForegroundFit | null
  hideBase?: boolean
  originalUnderlaySrc?: string
  showCheckerboard?: boolean
  shadowSrc?: string
  shadowOpacity?: number
  shadowOffsetX?: number
  shadowOffsetY?: number
  overlaySrc?: string
  overlayFilter?: string
  overlayOffsetX?: number
  overlayOffsetY?: number
  backgroundOffsetX?: number
  backgroundOffsetY?: number
  containerFilter?: string
  backgroundVignette?: number
  vignette?: number
  extraLayers?: ExtraImageLayer[]
  layerOrder?: string[]
  eraser?: InlineEraserBinding | null
  moveLayer?: {
    active: boolean
    x: number
    y: number
    onMove: (x: number, y: number, commit?: boolean) => void
  } | null
  onZoomChange: (nextZoom: number) => void
  onPanChange: (nextPan: { x: number; y: number }) => void
  onReset: () => void
}) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const eraserSubjectCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const eraserShadowCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const previewSrc = usePreviewImageSrc(src)
  const previewOverlaySrc = usePreviewImageSrc(overlaySrc)
  const previewOriginalUnderlaySrc = usePreviewImageSrc(originalUnderlaySrc)
  const stableSrc = useDecodedImageSrc(previewSrc) ?? previewSrc ?? src
  const stableShadowSrc = useDecodedImageSrc(shadowSrc)
  const stableOverlaySrc = useDecodedImageSrc(previewOverlaySrc) ?? previewOverlaySrc
  const dragStateRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    kind: "pan" | "move"
    lastX?: number
    lastY?: number
  } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null)
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number } | null>(null)

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) {
      return
    }
    const updateSize = () => {
      setViewportSize({ width: viewport.clientWidth, height: viewport.clientHeight })
    }
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])

  const fittedSize = useMemo(() => {
    if (!viewportSize || !naturalSize || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return null
    }
    const baseScale = Math.min(
      viewportSize.width / naturalSize.width,
      viewportSize.height / naturalSize.height
    )
    return {
      width: Math.max(1, naturalSize.width * baseScale * zoom),
      height: Math.max(1, naturalSize.height * baseScale * zoom),
    }
  }, [naturalSize, viewportSize, zoom])

  const eraserActive = Boolean(eraser?.active)
  const attachSubjectCanvas = eraser?.attachSubjectCanvas
  const attachShadowCanvas = eraser?.attachShadowCanvas

  useEffect(() => {
    if (!eraserActive || !attachSubjectCanvas || !attachShadowCanvas) return
    attachSubjectCanvas(eraserSubjectCanvasRef.current)
    attachShadowCanvas(eraserShadowCanvasRef.current)
    return () => {
      attachSubjectCanvas(null)
      attachShadowCanvas(null)
    }
  }, [eraserActive, attachSubjectCanvas, attachShadowCanvas])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) {
      return
    }

    function handleWheel(event: WheelEvent) {
      event.preventDefault()
      const step = event.deltaY < 0 ? 0.25 : -0.25
      onZoomChange(zoom + step)
    }

    viewport.addEventListener("wheel", handleWheel, { passive: false })
    return () => viewport.removeEventListener("wheel", handleWheel)
  }, [onZoomChange, zoom])

  return (
    <div
      ref={viewportRef}
      onDoubleClick={() => {
        if (eraser?.active) return
        if (zoom > 1) {
          onReset()
        } else {
          onZoomChange(2)
        }
      }}
      onPointerDown={(event) => {
        if (eraser?.active) return
        if (event.button !== 0) return
        if (moveLayer?.active) {
          try {
            event.currentTarget.setPointerCapture(event.pointerId)
          } catch {
            // ignore
          }
          dragStateRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originX: moveLayer.x,
            originY: moveLayer.y,
            kind: "move",
            lastX: moveLayer.x,
            lastY: moveLayer.y,
          }
          setIsDragging(true)
          return
        }
        if (zoom <= 1) {
          return
        }
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Pointer capture can fail for synthetic or already-released pointers.
        }
        dragStateRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originX: pan.x,
          originY: pan.y,
          kind: "pan",
        }
        setIsDragging(true)
      }}
      onPointerMove={(event) => {
        const drag = dragStateRef.current
        if (!drag || drag.pointerId !== event.pointerId) {
          return
        }
        if (drag.kind === "move" && moveLayer?.active) {
          const rectW = fittedSize?.width ?? (viewportRef.current?.clientWidth ?? 600) * zoom
          const rectH = fittedSize?.height ?? (viewportRef.current?.clientHeight ?? 800) * zoom
          const nextX = drag.originX + ((event.clientX - drag.startX) / Math.max(1, rectW)) * 100
          const nextY = drag.originY + ((event.clientY - drag.startY) / Math.max(1, rectH)) * 100
          drag.lastX = nextX
          drag.lastY = nextY
          moveLayer.onMove(nextX, nextY, false)
          return
        }
        onPanChange({
          x: drag.originX + (event.clientX - drag.startX),
          y: drag.originY + (event.clientY - drag.startY),
        })
      }}
      onPointerUp={(event) => {
        const drag = dragStateRef.current
        if (drag?.pointerId === event.pointerId) {
          if (drag.kind === "move" && moveLayer?.active) {
            moveLayer.onMove(drag.lastX ?? drag.originX, drag.lastY ?? drag.originY, true)
          }
          dragStateRef.current = null
          setIsDragging(false)
        }
      }}
      onPointerCancel={(event) => {
        const drag = dragStateRef.current
        if (drag?.pointerId === event.pointerId) {
          if (drag.kind === "move" && moveLayer?.active) {
            moveLayer.onMove(drag.lastX ?? drag.originX, drag.lastY ?? drag.originY, true)
          }
          dragStateRef.current = null
          setIsDragging(false)
        }
      }}
      className={cn(
        "flex h-full w-full flex-1 items-center justify-center overflow-hidden select-none",
        eraser?.active
          ? ""
          : moveLayer?.active
            ? "cursor-move"
            : zoom > 1
              ? isDragging
                ? "cursor-grabbing"
                : "cursor-grab"
            : "cursor-zoom-in"
      )}
    >
      <div
        className={cn(
          "relative flex shrink-0 items-center justify-center overflow-hidden",
          fittedSize ? "" : naturalSize ? "max-h-full max-w-full" : "h-full w-full"
        )}
        style={{
          width: fittedSize ? `${fittedSize.width}px` : undefined,
          height: fittedSize ? `${fittedSize.height}px` : undefined,
          aspectRatio:
            !fittedSize && naturalSize ? `${naturalSize.width} / ${naturalSize.height}` : undefined,
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
          ...(hideBase || showCheckerboard
            ? {
                backgroundImage:
                  "linear-gradient(45deg, #27272a 25%, transparent 25%), linear-gradient(-45deg, #27272a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #27272a 75%), linear-gradient(-45deg, transparent 75%, #27272a 75%)",
                backgroundSize: "16px 16px",
                backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
                backgroundColor: "#18181b",
              }
            : {}),
          ...(overlaySrc && containerFilter ? { filter: containerFilter } : {}),
        }}
      >
        {(() => {
          const orderedIds = resolveLayerOrder(Boolean(shadowSrc), extraLayers ?? [], layerOrder)
          const zIndexFor = (id: string) => {
            const idx = orderedIds.indexOf(id)
            return idx >= 0 ? orderedIds.length - idx : 1
          }
          return (
            <>
              {originalUnderlaySrc ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  alt={`${alt} original`}
                  decoding="sync"
                  draggable={false}
                  src={previewOriginalUnderlaySrc}
                  style={{ zIndex: 0 }}
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                />
              ) : null}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                alt={alt}
                data-region-id={regionId}
                decoding="sync"
                draggable={false}
                src={stableSrc}
                onLoad={(event) => {
                  const img = event.currentTarget
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight })
                  }
                }}
                style={{
                  position: "relative",
                  zIndex: zIndexFor(!overlaySrc && showCheckerboard ? "subject" : "background"),
                  filter,
                  opacity: hideBase || (eraser?.active && showCheckerboard) ? 0 : 1,
                  ...(fitTransform
                    ? {
                        transformOrigin: `${fitTransform.anchorXRatio * 100}% ${fitTransform.anchorYRatio * 100}%`,
                        transform: `translate(${fitTransform.shiftXRatio * 100}%, ${fitTransform.shiftYRatio * 100}%) scale(${fitTransform.scale})`,
                      }
                    : !overlaySrc && showCheckerboard && (overlayOffsetX || overlayOffsetY)
                      ? {
                          transform: `translate(${overlayOffsetX}%, ${overlayOffsetY}%)`,
                        }
                      : (overlaySrc || (!showCheckerboard && (backgroundOffsetX || backgroundOffsetY))) &&
                          (backgroundOffsetX || backgroundOffsetY)
                        ? {
                            transform: `translate(${backgroundOffsetX}%, ${backgroundOffsetY}%)`,
                          }
                        : {}),
                }}
                className={cn(
                  "object-contain",
                  fittedSize || naturalSize ? "h-full w-full" : "max-h-full max-w-full"
                )}
              />
              {backgroundVignette && backgroundVignette > 0 ? (
                <div
                  style={{ zIndex: zIndexFor("background") }}
                  className="pointer-events-none absolute inset-0"
                >
                  <div
                    className="h-full w-full"
                    style={{
                      background: `radial-gradient(circle, rgba(0,0,0,0) 35%, rgba(0,0,0,${(backgroundVignette / 100) * 0.85}) 100%)`,
                    }}
                  />
                </div>
              ) : null}
              {stableShadowSrc && !(eraser?.active && eraser.hasShadow && !eraser.editingExtraId) && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  alt={`${alt} shadow`}
                  decoding="sync"
                  draggable={false}
                  src={stableShadowSrc}
                  style={{
                    zIndex: zIndexFor("shadow"),
                    opacity: shadowOpacity,
                    mixBlendMode: "multiply",
                    transform:
                      shadowOffsetX || shadowOffsetY
                        ? `translate(${shadowOffsetX}%, ${shadowOffsetY}%)`
                        : undefined,
                  }}
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                />
              )}
              {eraser?.active && eraser.hasShadow && (() => {
                const editingExtra = eraser.editingExtraId
                  ? (extraLayers ?? []).find((l) => l.id === eraser.editingExtraId)
                  : undefined
                const ex = editingExtra ? editingExtra.offsetX : shadowOffsetX
                const ey = editingExtra ? editingExtra.offsetY : shadowOffsetY
                const es = editingExtra ? (editingExtra.scale ?? 100) / 100 : 1
                let extraFilter: string | undefined
                if (editingExtra) {
                  const b = editingExtra.brightness ?? 100
                  const hl = editingExtra.highlights ?? 0
                  const c = editingExtra.contrast ?? 100
                  const s = editingExtra.saturation ?? 100
                  const wrm = editingExtra.warmth ?? 0
                  const fp: string[] = []
                  if (b !== 100) fp.push(`brightness(${b}%)`)
                  if (hl !== 0) fp.push(`url(#fci-hl-extra-${editingExtra.id})`)
                  if (c !== 100) fp.push(`contrast(${c}%)`)
                  if (s !== 100) fp.push(`saturate(${s}%)`)
                  if (wrm > 0) fp.push(`sepia(${(wrm * 0.35).toFixed(1)}%)`)
                  if (wrm < 0) fp.push(`hue-rotate(${(wrm * 0.25).toFixed(1)}deg)`)
                  extraFilter = fp.length ? fp.join(" ") : undefined
                }
                return (
                  <canvas
                    ref={eraserShadowCanvasRef}
                    style={{
                      zIndex: zIndexFor(
                        eraser.editingExtraId ? `extra:${eraser.editingExtraId}` : "shadow"
                      ),
                      filter: extraFilter,
                      opacity: editingExtra
                        ? editingExtra.opacity / 100
                        : shadowSrc
                          ? shadowOpacity
                          : 0,
                      mixBlendMode: eraser.shadowBlendMode,
                      transform:
                        ex || ey || es !== 1
                          ? `translate(${ex}%, ${ey}%) scale(${es})`
                          : undefined,
                    }}
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  />
                )
              })()}
              {eraser?.active &&
                eraser.isLassoTool &&
                eraser.lassoWidth > 0 &&
                eraser.lassoHeight > 0 &&
                (eraser.lassoSelection || eraser.lassoPoints.length > 0) && (() => {
                  const editingExtra = eraser.editingExtraId
                    ? (extraLayers ?? []).find((l) => l.id === eraser.editingExtraId)
                    : undefined
                  const lx =
                    eraser.editTarget === "shadow"
                      ? editingExtra
                        ? editingExtra.offsetX
                        : shadowOffsetX
                      : overlayOffsetX
                  const ly =
                    eraser.editTarget === "shadow"
                      ? editingExtra
                        ? editingExtra.offsetY
                        : shadowOffsetY
                      : overlayOffsetY
                  const ls =
                    eraser.editTarget === "shadow" && editingExtra
                      ? (editingExtra.scale ?? 100) / 100
                      : 1
                  const lassoTransform =
                    lx || ly || ls !== 1
                      ? `translate(${lx}%, ${ly}%) scale(${ls})`
                      : undefined
                  return (
                  <svg
                    viewBox={`0 0 ${eraser.lassoWidth} ${eraser.lassoHeight}`}
                    preserveAspectRatio="xMidYMid meet"
                    style={{ zIndex: 45, transform: lassoTransform }}
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  >
                    {eraser.lassoSelection ? (
                      <>
                        <polygon
                          points={eraser.lassoSelection.map((p) => `${p.x},${p.y}`).join(" ")}
                          fill="rgba(56, 189, 248, 0.1)"
                          stroke="#000000"
                          strokeOpacity={0.55}
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                        />
                        <polygon
                          points={eraser.lassoSelection.map((p) => `${p.x},${p.y}`).join(" ")}
                          fill="none"
                          stroke="#ffffff"
                          strokeOpacity={0.78}
                          strokeDasharray="5 5"
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                          className="fci-marching-ants"
                        />
                      </>
                    ) : (
                      <>
                        <polyline
                          points={[
                            ...eraser.lassoPoints,
                            ...(eraser.lassoHoverPt ? [eraser.lassoHoverPt] : []),
                          ]
                            .map((p) => `${p.x},${p.y}`)
                            .join(" ")}
                          fill="none"
                          stroke="#000000"
                          strokeOpacity={0.55}
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                        />
                        <polyline
                          points={[
                            ...eraser.lassoPoints,
                            ...(eraser.lassoHoverPt ? [eraser.lassoHoverPt] : []),
                          ]
                            .map((p) => `${p.x},${p.y}`)
                            .join(" ")}
                          fill="none"
                          stroke="#ffffff"
                          strokeOpacity={0.78}
                          strokeDasharray="5 5"
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                        />
                        {eraser.lassoSubMode === "polygonal" &&
                          eraser.lassoPoints.map((p, idx) => (
                            <circle
                              key={`${idx}-${p.x}-${p.y}`}
                              cx={p.x}
                              cy={p.y}
                              r={
                                idx === 0 && eraser.lassoPoints.length >= 3
                                  ? Math.max(4, eraser.lassoWidth / 340)
                                  : Math.max(2, eraser.lassoWidth / 650)
                              }
                              opacity={0.78}
                              fill={
                                idx === 0 && eraser.lassoPoints.length >= 3
                                  ? "#22c55e"
                                  : "#ffffff"
                              }
                              stroke="#000000"
                              strokeOpacity={0.6}
                              strokeWidth={1}
                              vectorEffect="non-scaling-stroke"
                            />
                          ))}
                      </>
                    )}
                  </svg>
                  )
                })()}
              {eraser?.active ? (
                <canvas
                  ref={eraserSubjectCanvasRef}
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerEnter={eraser.onPointerEnter}
                  onPointerDown={eraser.onPointerDown}
                  onPointerMove={eraser.onPointerMove}
                  onPointerUp={eraser.onPointerUp}
                  onPointerCancel={eraser.onPointerUp}
                  onPointerLeave={eraser.onPointerLeave}
                  style={{
                    zIndex: zIndexFor("subject"),
                    filter: overlayFilter,
                    opacity: overlaySrc || (eraser?.active && !hideBase) ? 1 : 0,
                    transform:
                      overlayOffsetX || overlayOffsetY
                        ? `translate(${overlayOffsetX}%, ${overlayOffsetY}%)`
                        : undefined,
                    cursor: eraser.isPanTool
                      ? eraser.isPanning
                        ? "grabbing"
                        : "grab"
                      : eraser.isLassoTool
                        ? "crosshair"
                        : "none",
                  }}
                  className="absolute inset-0 h-full w-full touch-none object-contain"
                />
              ) : (
                stableOverlaySrc && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    alt={`${alt} subject`}
                    decoding="sync"
                    draggable={false}
                    src={stableOverlaySrc}
                    style={{
                      zIndex: zIndexFor("subject"),
                      filter: overlayFilter,
                      transform:
                        overlayOffsetX || overlayOffsetY
                          ? `translate(${overlayOffsetX}%, ${overlayOffsetY}%)`
                          : undefined,
                    }}
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  />
                )
              )}
              {(extraLayers ?? [])
                .filter((l) => l.visible && l.opacity > 0 && l.id !== eraser?.editingExtraId)
                .map((l) => {
                  const b = l.brightness ?? 100
                  const hl = l.highlights ?? 0
                  const c = l.contrast ?? 100
                  const s = l.saturation ?? 100
                  const wrm = l.warmth ?? 0
                  const filterParts: string[] = []
                  if (b !== 100) filterParts.push(`brightness(${b}%)`)
                  if (hl !== 0) filterParts.push(`url(#fci-hl-extra-${l.id})`)
                  if (c !== 100) filterParts.push(`contrast(${c}%)`)
                  if (s !== 100) filterParts.push(`saturate(${s}%)`)
                  if (wrm > 0) filterParts.push(`sepia(${(wrm * 0.35).toFixed(1)}%)`)
                  if (wrm < 0) filterParts.push(`hue-rotate(${(wrm * 0.25).toFixed(1)}deg)`)
                  return (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      key={l.id}
                      alt={l.name}
                      decoding="sync"
                      draggable={false}
                      src={l.src}
                      style={{
                        zIndex: zIndexFor(`extra:${l.id}`),
                        opacity: l.opacity / 100,
                        mixBlendMode: l.blendMode,
                        filter: filterParts.length > 0 ? filterParts.join(" ") : undefined,
                        transform: `translate(${l.offsetX}%, ${l.offsetY}%) scale(${(l.scale ?? 100) / 100})`,
                      }}
                      className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                    />
                  )
                })}
            </>
          )
        })()}
        {vignette && vignette > 0 ? (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              zIndex: (extraLayers?.length ?? 0) + 10,
              background: `radial-gradient(circle, rgba(0,0,0,0) 35%, rgba(0,0,0,${(vignette / 100) * 0.85}) 100%)`,
            }}
          />
        ) : null}
      </div>
    </div>
  )
})
