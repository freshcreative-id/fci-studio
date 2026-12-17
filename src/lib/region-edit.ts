import type { Locale } from "@/lib/i18n"

export type RegionEditAction = "remove" | "repair" | "fill"

export const REGION_EDIT_ACTIONS: RegionEditAction[] = ["remove", "repair", "fill"]

export type RegionEditActionCopy = {
  title: string
  description: string
  defaultPrompt: string
}

export type RegionEditCopy = {
  title: string
  open: string
  description: string
  hint: string
  tools: string
  lassoTool: string
  moveTool: string
  moveHint: string
  panHint: string
  actionLabel: string
  promptLabel: string
  fillPlaceholder: string
  expand: string
  feather: string
  undo: string
  clear: string
  apply: string
  applying: string
  cancel: string
  close: string
  noSelection: string
  selectionCount: string
  maskFailed: string
  imageFailed: string
  failed: string
  success: string
  outputNote: string
  fillRequired: string
  actions: Record<RegionEditAction, RegionEditActionCopy>
}

const en: RegionEditCopy = {
  title: "Region edit",
  open: "Edit region",
  description: "Lasso the area to change. The model edits only inside your selection.",
  hint: "Draw a loop around the area. Add more loops for multiple regions.",
  tools: "Tools",
  lassoTool: "Lasso",
  moveTool: "Move",
  moveHint: "Scroll to zoom, drag to pan.",
  panHint: "Hold Space while lassoing to pan.",
  actionLabel: "Action",
  promptLabel: "Instruction",
  fillPlaceholder: "Describe what should appear inside the lasso…",
  expand: "Expand",
  feather: "Feather",
  undo: "Undo loop",
  clear: "Clear",
  apply: "Apply edit",
  applying: "Applying…",
  cancel: "Cancel",
  close: "Close region editor",
  noSelection: "Lasso at least one area first.",
  selectionCount: "{count} region(s)",
  maskFailed: "Could not build the mask. Please try again.",
  imageFailed: "Could not load this image for editing.",
  failed: "Region edit failed.",
  success: "Region edit applied.",
  outputNote: "Output is PNG at the source resolution.",
  fillRequired: "Describe the fill before applying.",
  actions: {
    remove: {
      title: "Remove object",
      description: "Erase the lassoed object and rebuild the background.",
      defaultPrompt:
        "Remove the lassoed object completely and reconstruct the background, shadows, and texture so the area blends naturally. Keep everything outside the selection unchanged.",
    },
    repair: {
      title: "Repair area",
      description: "Restore damaged or messy details inside the selection.",
      defaultPrompt:
        "Repair the lassoed area: restore clean, natural detail and remove defects, clutter, or artifacts. Match the surrounding lighting, texture, and perspective. Keep everything outside the selection unchanged.",
    },
    fill: {
      title: "Generative fill",
      description: "Describe what should appear inside the selection.",
      defaultPrompt: "",
    },
  },
}

const zh: RegionEditCopy = {
  title: "局部编辑",
  open: "编辑局部",
  description: "用套索圈出要修改的区域，模型只会编辑圈选范围。",
  hint: "按住并拖动鼠标圈出区域，可多次圈选。",
  tools: "工具",
  lassoTool: "套索",
  moveTool: "移动",
  moveHint: "滚动缩放，拖拽平移。",
  panHint: "圈选时按住空格可平移。",
  actionLabel: "操作",
  promptLabel: "指令",
  fillPlaceholder: "描述圈选区域内要生成的内容…",
  expand: "扩展",
  feather: "羽化",
  undo: "撤销圈选",
  clear: "清除",
  apply: "应用编辑",
  applying: "正在应用…",
  cancel: "取消",
  close: "关闭局部编辑器",
  noSelection: "请先圈出至少一个区域。",
  selectionCount: "{count} 个区域",
  maskFailed: "无法生成蒙版，请重试。",
  imageFailed: "无法加载该图片进行编辑。",
  failed: "局部编辑失败。",
  success: "局部编辑已应用。",
  outputNote: "输出为原始分辨率的 PNG。",
  fillRequired: "请先描述要填充的内容。",
  actions: {
    remove: {
      title: "移除对象",
      description: "擦除圈选对象并自然重建背景。",
      defaultPrompt:
        "彻底移除圈选的对象，并重建背景、阴影与纹理，使区域自然融合。圈选范围之外的内容保持不变。",
    },
    repair: {
      title: "修复区域",
      description: "还原圈选内的破损或杂乱细节。",
      defaultPrompt:
        "修复圈选区域：恢复干净自然的细节，去除瑕疵、杂物或伪影，匹配周围的光照、纹理与透视。圈选范围之外的内容保持不变。",
    },
    fill: {
      title: "生成填充",
      description: "描述圈选区域内要生成的内容。",
      defaultPrompt: "",
    },
  },
}

const zhTW: RegionEditCopy = {
  title: "局部編輯",
  open: "編輯局部",
  description: "用套索圈出要修改的區域，模型只會編輯圈選範圍。",
  hint: "按住並拖曳滑鼠圈出區域，可多次圈選。",
  tools: "工具",
  lassoTool: "套索",
  moveTool: "移動",
  moveHint: "滾動縮放，拖曳平移。",
  panHint: "圈選時按住空白鍵可平移。",
  actionLabel: "操作",
  promptLabel: "指令",
  fillPlaceholder: "描述圈選區域內要生成的內容…",
  expand: "擴展",
  feather: "羽化",
  undo: "復原圈選",
  clear: "清除",
  apply: "套用編輯",
  applying: "正在套用…",
  cancel: "取消",
  close: "關閉局部編輯器",
  noSelection: "請先圈出至少一個區域。",
  selectionCount: "{count} 個區域",
  maskFailed: "無法產生遮罩，請重試。",
  imageFailed: "無法載入此圖片進行編輯。",
  failed: "局部編輯失敗。",
  success: "局部編輯已套用。",
  outputNote: "輸出為原始解析度的 PNG。",
  fillRequired: "請先描述要填滿的內容。",
  actions: {
    remove: {
      title: "移除物件",
      description: "擦除圈選物件並自然重建背景。",
      defaultPrompt:
        "徹底移除圈選的物件，並重建背景、陰影與紋理，使區域自然融合。圈選範圍之外的內容保持不變。",
    },
    repair: {
      title: "修復區域",
      description: "還原圈選內的破損或雜亂細節。",
      defaultPrompt:
        "修復圈選區域：恢復乾淨自然的細節，去除瑕疵、雜物或偽影，符合周圍的光照、紋理與透視。圈選範圍之外的內容保持不變。",
    },
    fill: {
      title: "生成填充",
      description: "描述圈選區域內要生成的內容。",
      defaultPrompt: "",
    },
  },
}

const ja: RegionEditCopy = {
  title: "部分編集",
  open: "部分を編集",
  description: "変更したい範囲をなぞって選択します。モデルは選択範囲の内側だけを編集します。",
  hint: "範囲を囲むようにドラッグしてください。複数回選択できます。",
  tools: "ツール",
  lassoTool: "なぞり選択",
  moveTool: "移動",
  moveHint: "スクロールでズーム、ドラッグで移動。",
  panHint: "選択中はスペースキーを押しながらドラッグで移動できます。",
  actionLabel: "操作",
  promptLabel: "指示",
  fillPlaceholder: "選択範囲に生成する内容を入力…",
  expand: "拡張",
  feather: "ぼかし",
  undo: "選択を戻す",
  clear: "クリア",
  apply: "編集を適用",
  applying: "適用中…",
  cancel: "キャンセル",
  close: "部分編集を閉じる",
  noSelection: "先に範囲を選択してください。",
  selectionCount: "{count} 個の範囲",
  maskFailed: "マスクを作成できませんでした。もう一度お試しください。",
  imageFailed: "この画像を読み込めませんでした。",
  failed: "部分編集に失敗しました。",
  success: "部分編集を適用しました。",
  outputNote: "元の解像度の PNG で出力されます。",
  fillRequired: "適用する前に内容を入力してください。",
  actions: {
    remove: {
      title: "オブジェクトを削除",
      description: "選択したオブジェクトを消し、背景を自然に再構築します。",
      defaultPrompt:
        "選択したオブジェクトを完全に削除し、背景・影・質感を再構築して自然になじませてください。選択範囲の外は変更しないでください。",
    },
    repair: {
      title: "範囲を修復",
      description: "選択範囲内の破損や雑然とした部分をきれいに復元します。",
      defaultPrompt:
        "選択範囲を修復してください。破損や雑然とした部分をきれいで自然なディテールに戻し、周囲の光・質感・遠近感に合わせてください。選択範囲の外は変更しないでください。",
    },
    fill: {
      title: "生成フィル",
      description: "選択範囲内に生成する内容を指定します。",
      defaultPrompt: "",
    },
  },
}

const ko: RegionEditCopy = {
  title: "부분 편집",
  open: "부분 편집",
  description: "바꿀 영역을 올가미로 선택하세요. 모델은 선택 영역 안만 편집합니다.",
  hint: "영역을 드래그해 둘러싸세요. 여러 영역을 추가할 수 있습니다.",
  tools: "도구",
  lassoTool: "올가미",
  moveTool: "이동",
  moveHint: "스크롤로 확대/축소, 드래그로 이동.",
  panHint: "선택 중 스페이스 키를 누른 채 드래그하면 이동합니다.",
  actionLabel: "작업",
  promptLabel: "지시문",
  fillPlaceholder: "선택 영역에 생성할 내용을 설명하세요…",
  expand: "확장",
  feather: "페더",
  undo: "선택 취소",
  clear: "지우기",
  apply: "편집 적용",
  applying: "적용 중…",
  cancel: "취소",
  close: "부분 편집 닫기",
  noSelection: "먼저 영역을 선택하세요.",
  selectionCount: "{count}개 영역",
  maskFailed: "마스크를 만들 수 없습니다. 다시 시도하세요.",
  imageFailed: "이 이미지를 불러올 수 없습니다.",
  failed: "부분 편집에 실패했습니다.",
  success: "부분 편집이 적용되었습니다.",
  outputNote: "원본 해상도의 PNG로 출력됩니다.",
  fillRequired: "적용하기 전에 내용을 입력하세요.",
  actions: {
    remove: {
      title: "개체 제거",
      description: "선택한 개체를 지우고 배경을 자연스럽게 재구성합니다.",
      defaultPrompt:
        "선택한 개체를 완전히 제거하고 배경, 그림자, 질감을 재구성해 자연스럽게 연결하세요. 선택 영역 밖은 변경하지 마세요.",
    },
    repair: {
      title: "영역 복구",
      description: "선택 영역의 손상되거나 지저분한 부분을 복원합니다.",
      defaultPrompt:
        "선택 영역을 복구하세요. 손상되거나 지저분한 부분을 깨끗하고 자연스러운 디테일로 되돌리고 주변 조명, 질감, 원근에 맞추세요. 선택 영역 밖은 변경하지 마세요.",
    },
    fill: {
      title: "생성 채우기",
      description: "선택 영역에 생성할 내용을 설명합니다.",
      defaultPrompt: "",
    },
  },
}

const es: RegionEditCopy = {
  title: "Edición por región",
  open: "Editar región",
  description: "Delimita con el lazo el área a cambiar. El modelo solo edita dentro de la selección.",
  hint: "Dibuja un lazo alrededor del área. Puedes añadir varias selecciones.",
  tools: "Herramientas",
  lassoTool: "Lazo",
  moveTool: "Mover",
  moveHint: "Desplázate para hacer zoom, arrastra para mover.",
  panHint: "Mantén Espacio mientras delimitas para desplazar.",
  actionLabel: "Acción",
  promptLabel: "Instrucción",
  fillPlaceholder: "Describe lo que debe aparecer dentro del lazo…",
  expand: "Expandir",
  feather: "Difuminar",
  undo: "Deshacer lazo",
  clear: "Limpiar",
  apply: "Aplicar edición",
  applying: "Aplicando…",
  cancel: "Cancelar",
  close: "Cerrar editor de región",
  noSelection: "Delimita al menos un área primero.",
  selectionCount: "{count} región/es",
  maskFailed: "No se pudo crear la máscara. Inténtalo de nuevo.",
  imageFailed: "No se pudo cargar esta imagen para editarla.",
  failed: "La edición por región falló.",
  success: "Edición por región aplicada.",
  outputNote: "La salida es PNG a la resolución original.",
  fillRequired: "Describe el relleno antes de aplicar.",
  actions: {
    remove: {
      title: "Quitar objeto",
      description: "Borra el objeto delimitado y reconstruye el fondo.",
      defaultPrompt:
        "Elimina por completo el objeto delimitado y reconstruye el fondo, las sombras y la textura para que la zona se integre con naturalidad. No cambies nada fuera de la selección.",
    },
    repair: {
      title: "Reparar área",
      description: "Restaura detalles dañados o desordenados dentro de la selección.",
      defaultPrompt:
        "Repara el área delimitada: restaura detalles limpios y naturales, elimina defectos, desorden o artefactos y ajusta la iluminación, textura y perspectiva del entorno. No cambies nada fuera de la selección.",
    },
    fill: {
      title: "Relleno generativo",
      description: "Describe lo que debe aparecer dentro de la selección.",
      defaultPrompt: "",
    },
  },
}

const fr: RegionEditCopy = {
  title: "Édition par zone",
  open: "Modifier une zone",
  description: "Entourez au lasso la zone à modifier. Le modèle ne retouche que la sélection.",
  hint: "Dessinez une boucle autour de la zone. Ajoutez plusieurs sélections si besoin.",
  tools: "Outils",
  lassoTool: "Lasso",
  moveTool: "Déplacer",
  moveHint: "Molette pour zoomer, glisser pour déplacer.",
  panHint: "Maintenez Espace pendant le lasso pour déplacer la vue.",
  actionLabel: "Action",
  promptLabel: "Instruction",
  fillPlaceholder: "Décrivez ce qui doit apparaître dans le lasso…",
  expand: "Étendre",
  feather: "Adoucir",
  undo: "Annuler le lasso",
  clear: "Effacer",
  apply: "Appliquer",
  applying: "Application…",
  cancel: "Annuler",
  close: "Fermer l’éditeur de zone",
  noSelection: "Entourez d’abord au moins une zone.",
  selectionCount: "{count} zone(s)",
  maskFailed: "Impossible de créer le masque. Réessayez.",
  imageFailed: "Impossible de charger cette image pour la modifier.",
  failed: "L’édition par zone a échoué.",
  success: "Édition par zone appliquée.",
  outputNote: "Sortie PNG à la résolution d’origine.",
  fillRequired: "Décrivez le remplissage avant d’appliquer.",
  actions: {
    remove: {
      title: "Supprimer l’objet",
      description: "Efface l’objet entouré et reconstruit le fond.",
      defaultPrompt:
        "Supprime complètement l’objet entouré et reconstruis le fond, les ombres et la texture pour une intégration naturelle. Ne modifie rien en dehors de la sélection.",
    },
    repair: {
      title: "Réparer la zone",
      description: "Restaure les détails abîmés ou encombrés de la sélection.",
      defaultPrompt:
        "Répare la zone entourée : restaure des détails propres et naturels, supprime les défauts, l’encombrement ou les artefacts, et respecte la lumière, la texture et la perspective environnantes. Ne modifie rien en dehors de la sélection.",
    },
    fill: {
      title: "Remplissage génératif",
      description: "Décrivez ce qui doit apparaître dans la sélection.",
      defaultPrompt: "",
    },
  },
}

const de: RegionEditCopy = {
  title: "Bereich bearbeiten",
  open: "Bereich bearbeiten",
  description: "Umfahre den zu ändernden Bereich mit dem Lasso. Das Modell bearbeitet nur die Auswahl.",
  hint: "Ziehe eine Schleife um den Bereich. Mehrere Auswahlen sind möglich.",
  tools: "Werkzeuge",
  lassoTool: "Lasso",
  moveTool: "Verschieben",
  moveHint: "Scrollen zum Zoomen, ziehen zum Verschieben.",
  panHint: "Leertaste während des Lassos halten, um zu schwenken.",
  actionLabel: "Aktion",
  promptLabel: "Anweisung",
  fillPlaceholder: "Beschreibe, was im Lasso erscheinen soll…",
  expand: "Erweitern",
  feather: "Weichzeichnen",
  undo: "Lasso zurück",
  clear: "Löschen",
  apply: "Bearbeitung anwenden",
  applying: "Wird angewendet…",
  cancel: "Abbrechen",
  close: "Bereichseditor schließen",
  noSelection: "Umfahre zuerst mindestens einen Bereich.",
  selectionCount: "{count} Bereich(e)",
  maskFailed: "Maske konnte nicht erstellt werden. Bitte erneut versuchen.",
  imageFailed: "Dieses Bild konnte nicht zum Bearbeiten geladen werden.",
  failed: "Bereichsbearbeitung fehlgeschlagen.",
  success: "Bereichsbearbeitung angewendet.",
  outputNote: "Ausgabe als PNG in Originalauflösung.",
  fillRequired: "Beschreibe die Füllung vor dem Anwenden.",
  actions: {
    remove: {
      title: "Objekt entfernen",
      description: "Entfernt das umfahrene Objekt und rekonstruiert den Hintergrund.",
      defaultPrompt:
        "Entferne das umfahrene Objekt vollständig und rekonstruiere Hintergrund, Schatten und Textur, damit der Bereich natürlich verschmilzt. Ändere nichts außerhalb der Auswahl.",
    },
    repair: {
      title: "Bereich reparieren",
      description: "Stellt beschädigte oder unruhige Details in der Auswahl wieder her.",
      defaultPrompt:
        "Repariere den umfahrenen Bereich: Stelle saubere, natürliche Details wieder her, entferne Defekte, Unordnung oder Artefakte und passe dich an Licht, Textur und Perspektive der Umgebung an. Ändere nichts außerhalb der Auswahl.",
    },
    fill: {
      title: "Generative Füllung",
      description: "Beschreibe, was in der Auswahl erscheinen soll.",
      defaultPrompt: "",
    },
  },
}

const pt: RegionEditCopy = {
  title: "Edição por região",
  open: "Editar região",
  description: "Contorne com o laço a área a alterar. O modelo edita apenas dentro da seleção.",
  hint: "Desenhe um laço ao redor da área. Você pode adicionar várias seleções.",
  tools: "Ferramentas",
  lassoTool: "Laço",
  moveTool: "Mover",
  moveHint: "Role para ampliar, arraste para mover.",
  panHint: "Segure Espaço ao contornar para mover a vista.",
  actionLabel: "Ação",
  promptLabel: "Instrução",
  fillPlaceholder: "Descreva o que deve aparecer dentro do laço…",
  expand: "Expandir",
  feather: "Suavizar",
  undo: "Desfazer laço",
  clear: "Limpar",
  apply: "Aplicar edição",
  applying: "Aplicando…",
  cancel: "Cancelar",
  close: "Fechar editor de região",
  noSelection: "Contorne pelo menos uma área primeiro.",
  selectionCount: "{count} região(ões)",
  maskFailed: "Não foi possível criar a máscara. Tente novamente.",
  imageFailed: "Não foi possível carregar esta imagem para edição.",
  failed: "A edição por região falhou.",
  success: "Edição por região aplicada.",
  outputNote: "A saída é PNG na resolução original.",
  fillRequired: "Descreva o preenchimento antes de aplicar.",
  actions: {
    remove: {
      title: "Remover objeto",
      description: "Apaga o objeto contornado e reconstrói o fundo.",
      defaultPrompt:
        "Remova completamente o objeto contornado e reconstrua o fundo, as sombras e a textura para uma integração natural. Não altere nada fora da seleção.",
    },
    repair: {
      title: "Reparar área",
      description: "Restaura detalhes danificados ou desorganizados da seleção.",
      defaultPrompt:
        "Restaure a área contornada: recupere detalhes limpos e naturais, remova defeitos, desordem ou artefatos e combine com a iluminação, textura e perspectiva ao redor. Não altere nada fora da seleção.",
    },
    fill: {
      title: "Preenchimento generativo",
      description: "Descreva o que deve aparecer dentro da seleção.",
      defaultPrompt: "",
    },
  },
}

const regionEditMessages: Record<Locale, RegionEditCopy> = {
  en,
  zh,
  "zh-TW": zhTW,
  ja,
  ko,
  es,
  fr,
  de,
  pt,
}

export function getRegionEditCopy(locale: Locale) {
  return regionEditMessages[locale] ?? en
}
