import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bold,
  Braces,
  Circle,
  Code,
  Highlighter,
  ImagePlus,
  Italic,
  Layers,
  List,
  Mic,
  Pin,
  Square,
  Trash2,
  Underline,
  Volume2,
  X,
} from 'lucide-react';
import {
  findDuplicateNotes,
  type Deck,
  type ImageOcclusionMask,
  type Note,
  type Notetype,
} from '@kortex/shared';
import { getAuthToken, resolveMediaUrl, uploadMediaFileApi } from '../lib/apiClient.js';

interface CardEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  decks: Deck[];
  notetypes: Notetype[];
  notes: Note[];
  initialDeckId?: string;
  editingNote?: Note | null;
  onOpenManageNotetypes: () => void;
  onSave: (data: {
    noteId?: string;
    deckId: string;
    notetypeId: string;
    fields: string[];
    tags: string[];
  }) => Promise<void>;
}

export const CardEditorModal: React.FC<CardEditorModalProps> = ({
  isOpen,
  onClose,
  decks,
  notetypes,
  notes,
  initialDeckId,
  editingNote,
  onOpenManageNotetypes,
  onSave,
}) => {
  const [deckId, setDeckId] = useState<string>('');
  const [notetypeId, setNotetypeId] = useState<string>('');
  const [fields, setFields] = useState<string[]>(['', '']);
  const [stickyFields, setStickyFields] = useState<Record<number, boolean>>({});
  const [htmlModeFields, setHtmlModeFields] = useState<Record<number, boolean>>({});
  const [activeFieldIdx, setActiveFieldIdx] = useState<number>(0);
  const [tagsInput, setTagsInput] = useState<string>('');
  const [clozeCounter, setClozeCounter] = useState<number>(1);
  const [saving, setSaving] = useState(false);

  // Microphone recorder state
  const [recordingFieldIdx, setRecordingFieldIdx] = useState<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Image Occlusion interactive drawing state
  const [ioShapeTool, setIoShapeTool] = useState<'rect' | 'ellipse'>('rect');
  const [ioMasks, setIoMasks] = useState<ImageOcclusionMask[]>([]);
  const [ioMode, setIoMode] = useState<'hide-all-guess-one' | 'hide-one-guess-one'>(
    'hide-all-guess-one'
  );
  const [drawingStart, setDrawingStart] = useState<{ x: number; y: number } | null>(null);
  const [draftRect, setDraftRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const ioContainerRef = useRef<HTMLDivElement | null>(null);

  const selectedNotetype = notetypes.find((n) => n.id === notetypeId) || notetypes[0];

  const selectableDecks = useMemo(
    () =>
      decks
        .filter((d) => !d.deleted && (!d.isFiltered || d.id === deckId))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [decks, deckId]
  );

  useEffect(() => {
    if (!isOpen) return;
    const defaultDeck =
      initialDeckId || decks.find((d) => !d.isFiltered)?.id || decks[0]?.id || 'deck-welcome';
    setDeckId(defaultDeck);

    if (editingNote) {
      setNotetypeId(editingNote.notetypeId);
      setFields([...editingNote.fields]);
      setTagsInput(editingNote.tags.join(' '));
      const nt = notetypes.find((n) => n.id === editingNote.notetypeId);
      if (nt?.kind === 'image_occlusion') {
        try {
          setIoMasks(JSON.parse(editingNote.fields[1] || '[]') as ImageOcclusionMask[]);
        } catch {
          setIoMasks([]);
        }
        setIoMode(
          editingNote.fields[4] === 'hide-one-guess-one'
            ? 'hide-one-guess-one'
            : 'hide-all-guess-one'
        );
      }
    } else {
      const defaultNt = notetypes[0]?.id || 'nt-basic';
      setNotetypeId(defaultNt);
      const ntObj = notetypes.find((n) => n.id === defaultNt);
      const stickyInit: Record<number, boolean> = {};
      ntObj?.fields.forEach((f, i) => {
        if (f.sticky) stickyInit[i] = true;
      });
      setStickyFields(stickyInit);
      setFields(new Array(ntObj?.fields.length || 2).fill(''));
      setIoMasks([]);
      setTagsInput('');
      setClozeCounter(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editingNote?.id, initialDeckId]);

  const duplicateNotes = useMemo(() => {
    if (!selectedNotetype || selectedNotetype.kind === 'image_occlusion') return [];
    return findDuplicateNotes(fields[0] || '', selectedNotetype.id, notes, editingNote?.id);
  }, [fields, selectedNotetype, notes, editingNote]);

  if (!isOpen || !selectedNotetype) return null;

  const handleNotetypeChange = (nextNtId: string) => {
    setNotetypeId(nextNtId);
    const nt = notetypes.find((n) => n.id === nextNtId);
    if (nt) {
      setFields((prev) => nt.fields.map((_, idx) => prev[idx] ?? ''));
      if (nt.kind === 'image_occlusion') {
        setIoMasks([]);
      }
    }
  };

  const wrapSelectionOrAppend = (prefix: string, suffix: string) => {
    setFields((prev) => {
      const copy = [...prev];
      const cur = copy[activeFieldIdx] || '';
      copy[activeFieldIdx] = `${cur}${prefix}texto${suffix}`;
      return copy;
    });
  };

  const insertCloze = (sameNumber = false) => {
    const num = sameNumber ? Math.max(1, clozeCounter - 1) : clozeCounter;
    setFields((prev) => {
      const next = [...prev];
      const targetIdx = activeFieldIdx;
      next[targetIdx] = `${next[targetIdx] || ''} {{c${num}::oculto}}`.trim();
      return next;
    });
    if (!sameNumber) setClozeCounter((c) => c + 1);
  };

  const uploadOrInlineFile = async (file: File): Promise<{ tagHtml: string; rawUrl: string }> => {
    if (getAuthToken()) {
      const uploaded = await uploadMediaFileApi(file);
      // Store clean relative filename (NEVER a URL containing `?token=...`) so shared/exported decks never leak auth tokens!
      const tagHtml = file.type.startsWith('audio/')
        ? `[sound:${uploaded.filename}]`
        : `<img src="${uploaded.filename}" alt="" />`;
      return { tagHtml, rawUrl: uploaded.filename };
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const tagHtml = file.type.startsWith('audio/')
      ? `<audio controls src="${dataUrl}"></audio>`
      : `<img src="${dataUrl}" alt="" />`;
    return { tagHtml, rawUrl: dataUrl };
  };

  const handleMediaAttach = async (fieldIdx: number, file: File) => {
    const { tagHtml, rawUrl } = await uploadOrInlineFile(file);
    if (selectedNotetype.kind === 'image_occlusion' && fieldIdx === 0) {
      setFields((prev) => {
        const copy = [...prev];
        copy[0] = rawUrl;
        return copy;
      });
      return;
    }
    setFields((prev) => {
      const copy = [...prev];
      copy[fieldIdx] = `${copy[fieldIdx] || ''}\n${tagHtml}`.trim();
      return copy;
    });
  };

  const toggleMicRecording = async (fieldIdx: number) => {
    if (recordingFieldIdx !== null) {
      mediaRecorderRef.current?.stop();
      setRecordingFieldIdx(null);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        for (const t of stream.getTracks()) t.stop();
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `voz_${Date.now()}.webm`, { type: 'audio/webm' });
        await handleMediaAttach(fieldIdx, file);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingFieldIdx(fieldIdx);
    } catch {
      window.alert('Não foi possível acessar o microfone neste navegador.');
    }
  };

  // Image Occlusion Pointer Handlers
  const getRelCoords = (e: React.MouseEvent) => {
    const box = ioContainerRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    const x = Math.max(0, Math.min(100, ((e.clientX - box.left) / box.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - box.top) / box.height) * 100));
    return { x, y };
  };

  const handleIoMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const pt = getRelCoords(e);
    setDrawingStart(pt);
    setDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handleIoMouseMove = (e: React.MouseEvent) => {
    if (!drawingStart) return;
    const pt = getRelCoords(e);
    setDraftRect({
      x: Math.min(drawingStart.x, pt.x),
      y: Math.min(drawingStart.y, pt.y),
      w: Math.abs(pt.x - drawingStart.x),
      h: Math.abs(pt.y - drawingStart.y),
    });
  };

  const handleIoMouseUp = () => {
    if (draftRect && draftRect.w >= 2 && draftRect.h >= 2) {
      const nextOrd =
        ioMasks.length > 0 ? Math.max(...ioMasks.map((m) => m.groupOrd)) + 1 : 0;
      const newMask: ImageOcclusionMask = {
        id: `m_${crypto.randomUUID().slice(0, 6)}`,
        shape: ioShapeTool,
        x: Number(draftRect.x.toFixed(2)),
        y: Number(draftRect.y.toFixed(2)),
        width: Number(draftRect.w.toFixed(2)),
        height: Number(draftRect.h.toFixed(2)),
        groupOrd: nextOrd,
      };
      setIoMasks((prev) => [...prev, newMask]);
    }
    setDrawingStart(null);
    setDraftRect(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let finalFields = [...fields];

    if (selectedNotetype.kind === 'image_occlusion') {
      if (!finalFields[0]?.trim() || ioMasks.length === 0) {
        window.alert('Envie uma imagem e desenhe pelo menos 1 máscara sobre ela.');
        return;
      }
      // Normalize sequential groupOrds 0..N-1
      const normalizedMasks = ioMasks.map((m, idx) => ({ ...m, groupOrd: idx }));
      finalFields = [
        finalFields[0],
        JSON.stringify(normalizedMasks),
        finalFields[2] || '',
        finalFields[3] || '',
        ioMode,
      ];
    } else if (!finalFields.some((f) => f.trim().length > 0)) {
      return;
    }

    setSaving(true);
    try {
      await onSave({
        noteId: editingNote?.id,
        deckId,
        notetypeId: selectedNotetype.id,
        fields: finalFields,
        tags: tagsInput.trim().split(/\s+/).filter(Boolean),
      });
      if (editingNote) {
        onClose();
      } else {
        setFields((prev) =>
          selectedNotetype.fields.map((_, idx) => (stickyFields[idx] ? prev[idx] || '' : ''))
        );
        setIoMasks([]);
        setClozeCounter(1);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5 backdrop-blur-xs">
      <div className="oni-modal-card w-full max-w-3xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold">
              {editingNote ? 'Editar Nota / Cartão' : 'Adicionar Cartão (Editor Anki)'}
            </h2>
            <p className="text-[11px] opacity-65">
              Rich-Text, Cloze, LaTeX, Áudio por Microfone, TTS e Oclusão de Imagem
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenManageNotetypes}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Modelos</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="oni-eyebrow block mb-1">BARALHO</label>
              <select
                value={deckId}
                onChange={(e) => setDeckId(e.target.value)}
                className="oni-input w-full px-3 py-2 text-xs"
              >
                {selectableDecks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.icon ? `${d.icon} ${d.name}` : d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="oni-eyebrow block mb-1">TIPO DE NOTA (MODELO)</label>
              <select
                value={selectedNotetype.id}
                onChange={(e) => handleNotetypeChange(e.target.value)}
                className="oni-input w-full px-3 py-2 text-xs"
              >
                {notetypes.map((nt) => (
                  <option key={nt.id} value={nt.id}>
                    {nt.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Interactive Image Occlusion Editor */}
          {selectedNotetype.kind === 'image_occlusion' ? (
            <div className="space-y-3 text-xs">
              <div
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIoShapeTool('rect')}
                    className="px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 font-semibold cursor-pointer"
                    style={{
                      background: ioShapeTool === 'rect' ? 'var(--accent-color)' : 'transparent',
                      color: ioShapeTool === 'rect' ? 'var(--accent-fg)' : 'var(--fg)',
                    }}
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Retângulo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIoShapeTool('ellipse')}
                    className="px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 font-semibold cursor-pointer"
                    style={{
                      background: ioShapeTool === 'ellipse' ? 'var(--accent-color)' : 'transparent',
                      color: ioShapeTool === 'ellipse' ? 'var(--accent-fg)' : 'var(--fg)',
                    }}
                  >
                    <Circle className="w-3.5 h-3.5" />
                    <span>Elipse</span>
                  </button>
                  {ioMasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setIoMasks((m) => m.slice(0, -1))}
                      className="px-2.5 py-1.5 rounded-lg text-red-400 hover:bg-red-500/15 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Desfazer Máscara ({ioMasks.length})</span>
                    </button>
                  )}
                </div>

                <select
                  value={ioMode}
                  onChange={(e) =>
                    setIoMode(e.target.value as 'hide-all-guess-one' | 'hide-one-guess-one')
                  }
                  className="oni-input px-2.5 py-1.5"
                >
                  <option value="hide-all-guess-one">Esconder Todos, Adivinhar Um</option>
                  <option value="hide-one-guess-one">Esconder Um, Adivinhar Um</option>
                </select>
              </div>

              {!fields[0] ? (
                <label
                  className="flex flex-col items-center justify-center gap-2 p-8 rounded-2xl border-2 border-dashed cursor-pointer hover:bg-[var(--surface-subtle)]"
                  style={{ borderColor: 'var(--accent-color)' }}
                >
                  <ImagePlus className="w-8 h-8" style={{ color: 'var(--accent-color)' }} />
                  <span className="font-semibold text-sm">
                    Clique para enviar uma imagem (diagrama, mapa, anatomia)
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleMediaAttach(0, f);
                    }}
                  />
                </label>
              ) : (
                <div className="text-center space-y-2">
                  <p className="opacity-75">
                    Arraste sobre a imagem para desenhar máscaras ({ioMasks.length} cartão(ões) será(ão) gerado(s)):
                  </p>
                  <div
                    ref={ioContainerRef}
                    onMouseDown={handleIoMouseDown}
                    onMouseMove={handleIoMouseMove}
                    onMouseUp={handleIoMouseUp}
                    className="relative inline-block max-w-full cursor-crosshair select-none rounded-xl overflow-hidden border"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <img
                      src={resolveMediaUrl(fields[0])}
                      alt="Base Occlusion"
                      className="block max-h-[380px] max-w-full pointer-events-none"
                    />
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      {ioMasks.map((m, idx) =>
                        m.shape === 'ellipse' ? (
                          <g key={m.id}>
                            <ellipse
                              cx={m.x + m.width / 2}
                              cy={m.y + m.height / 2}
                              rx={m.width / 2}
                              ry={m.height / 2}
                              fill="rgba(251, 191, 36, 0.86)"
                              stroke="#b45309"
                              strokeWidth="0.45"
                            />
                            <text
                              x={m.x + m.width / 2}
                              y={m.y + m.height / 2 + 1.2}
                              textAnchor="middle"
                              fontSize="3.4"
                              fontWeight="bold"
                              fill="#1f2937"
                            >
                              {idx + 1}
                            </text>
                          </g>
                        ) : (
                          <g key={m.id}>
                            <rect
                              x={m.x}
                              y={m.y}
                              width={m.width}
                              height={m.height}
                              fill="rgba(251, 191, 36, 0.86)"
                              stroke="#b45309"
                              strokeWidth="0.45"
                              rx="0.8"
                            />
                            <text
                              x={m.x + m.width / 2}
                              y={m.y + m.height / 2 + 1.2}
                              textAnchor="middle"
                              fontSize="3.4"
                              fontWeight="bold"
                              fill="#1f2937"
                            >
                              {idx + 1}
                            </text>
                          </g>
                        )
                      )}
                      {draftRect && (
                        <rect
                          x={draftRect.x}
                          y={draftRect.y}
                          width={draftRect.w}
                          height={draftRect.h}
                          fill="rgba(56, 189, 248, 0.45)"
                          stroke="#38bdf8"
                          strokeWidth="0.5"
                        />
                      )}
                    </svg>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setFields((p) => ['', p[1] || '', p[2] || '', p[3] || '', p[4] || '']);
                        setIoMasks([]);
                      }}
                      className="text-[11px] underline opacity-75 hover:opacity-100 cursor-pointer"
                    >
                      Trocar imagem
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="oni-eyebrow block mb-1">CABEÇALHO / PERGUNTA (OPCIONAL)</label>
                  <input
                    type="text"
                    value={fields[2] ?? ''}
                    onChange={(e) =>
                      setFields((p) => [p[0] || '', p[1] || '', e.target.value, p[3] || '', p[4] || ''])
                    }
                    placeholder="ex: Anatomia Cardíaca"
                    className="oni-input w-full px-3 py-2"
                  />
                </div>
                <div>
                  <label className="oni-eyebrow block mb-1">COMENTÁRIO NO VERSO (OPCIONAL)</label>
                  <input
                    type="text"
                    value={fields[3] ?? ''}
                    onChange={(e) =>
                      setFields((p) => [p[0] || '', p[1] || '', p[2] || '', e.target.value, p[4] || ''])
                    }
                    placeholder="Observações extras..."
                    className="oni-input w-full px-3 py-2"
                  />
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Rich-Text Formatting Toolbar */}
              <div
                className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl border"
                style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={() => wrapSelectionOrAppend('<b>', '</b>')}
                  className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                  title="Negrito"
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelectionOrAppend('<i>', '</i>')}
                  className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                  title="Itálico"
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelectionOrAppend('<u>', '</u>')}
                  className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                  title="Sublinhado"
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    wrapSelectionOrAppend('<mark style="background:#fde047;color:#111">', '</mark>')
                  }
                  className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                  title="Marca-texto"
                >
                  <Highlighter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelectionOrAppend('<ul><li>', '</li></ul>')}
                  className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                  title="Lista"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelectionOrAppend('\\( ', ' \\)')}
                  className="px-2 py-1 rounded-lg text-[11px] font-mono font-bold hover:bg-[var(--highlight-bg)] cursor-pointer"
                  title="Fórmula Matemática LaTeX"
                >
                  ∑ Math
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fldName = selectedNotetype.fields[activeFieldIdx]?.name || 'Frente';
                    setFields((prev) => {
                      const copy = [...prev];
                      copy[activeFieldIdx] = `${copy[activeFieldIdx] || ''} {{tts pt_BR:${fldName}}}`.trim();
                      return copy;
                    });
                  }}
                  className="px-2 py-1 rounded-lg text-[11px] font-semibold hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1 cursor-pointer"
                  title="Inserir Voz Sintetizada TTS"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>TTS</span>
                </button>

                {selectedNotetype.kind === 'cloze' && (
                  <>
                    <button
                      type="button"
                      onClick={() => insertCloze(false)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold onigiri-btn-primary inline-flex items-center gap-1 cursor-pointer ml-auto"
                    >
                      <Braces className="w-3.5 h-3.5" />
                      <span>[...] c{clozeCounter}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => insertCloze(true)}
                      className="px-2 py-1 rounded-lg text-[11px] border hover:bg-[var(--highlight-bg)] cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                      title="Mesmo número Cloze"
                    >
                      =c{Math.max(1, clozeCounter - 1)}
                    </button>
                  </>
                )}
              </div>

              {duplicateNotes.length > 0 && (
                <div className="p-2.5 rounded-xl text-xs bg-amber-500/15 border border-amber-500/40 text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Atenção: Já existe(m) <b>{duplicateNotes.length}</b> nota(s) com este mesmo
                    primeiro campo neste modelo!
                  </span>
                </div>
              )}

              {selectedNotetype.fields.map((fieldDef, idx) => (
                <div key={fieldDef.ord} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="oni-eyebrow">{fieldDef.name}</label>
                    <div className="flex items-center gap-2.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setStickyFields((p) => ({ ...p, [idx]: !p[idx] }))
                        }
                        className={`inline-flex items-center gap-1 cursor-pointer ${
                          stickyFields[idx] ? 'text-amber-400 font-bold' : 'opacity-65 hover:opacity-100'
                        }`}
                        title="Fixar valor deste campo ao adicionar vários cartões"
                      >
                        <Pin className="w-3.5 h-3.5" />
                        <span>{stickyFields[idx] ? 'Fixado' : 'Fixar'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void toggleMicRecording(idx)}
                        className={`inline-flex items-center gap-1 cursor-pointer ${
                          recordingFieldIdx === idx
                            ? 'text-red-400 font-bold animate-pulse'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                        title="Gravar áudio pelo microfone"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>{recordingFieldIdx === idx ? 'Parar Gravação' : 'Gravar Voz'}</span>
                      </button>

                      <label className="inline-flex items-center gap-1 opacity-75 hover:opacity-100 cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>Mídia</span>
                        <input
                          type="file"
                          accept="image/*,audio/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleMediaAttach(idx, f);
                          }}
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          setHtmlModeFields((p) => ({ ...p, [idx]: !p[idx] }))
                        }
                        className="opacity-65 hover:opacity-100 cursor-pointer"
                        title="Ver código HTML"
                      >
                        <Code className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={idx === 0 ? 3 : 4}
                    dir={fieldDef.rtl ? 'rtl' : 'ltr'}
                    value={fields[idx] ?? ''}
                    onFocus={() => setActiveFieldIdx(idx)}
                    onPaste={(e) => {
                      const files = Array.from(e.clipboardData.files);
                      const img = files.find((f) => f.type.startsWith('image/'));
                      if (img) {
                        e.preventDefault();
                        void handleMediaAttach(idx, img);
                      }
                    }}
                    onChange={(e) =>
                      setFields((prev) => {
                        const copy = [...prev];
                        copy[idx] = e.target.value;
                        return copy;
                      })
                    }
                    placeholder={`Conteúdo de ${fieldDef.name} (cole imagens com Ctrl+V)...`}
                    className={`oni-input w-full p-3 text-sm ${
                      htmlModeFields[idx] ? 'font-mono text-xs' : ''
                    }`}
                  />
                </div>
              ))}
            </>
          )}

          <div>
            <label className="oni-eyebrow block mb-1">TAGS (SEPARADAS POR ESPAÇO)</label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="ex: medicina cardiologia aula_01"
              className="oni-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="onigiri-btn-primary px-5 py-2 rounded-xl text-xs shadow cursor-pointer"
            >
              {saving ? 'Salvando...' : editingNote ? 'Salvar Alterações' : 'Adicionar Cartão'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
