import { zodResolver } from '@hookform/resolvers/zod'
import { Check, ChevronRight, Eye, NotebookPen, Pencil, Plus, Trash2, UserPlus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useParams } from 'react-router-dom'
import type { z } from 'zod'
import { TopBar } from '../../components/shell/TopBar'
import { GradeEntryTable, isValidGrade } from '../../components/teacher/GradeEntryTable'
import { PastilleCouleur } from '../../components/teacher/PastilleCouleur'
import { ActionBar } from '../../components/ui/ActionBar'
import { Badge } from '../../components/ui/Badge'
import { BottomSheet } from '../../components/ui/BottomSheet'
import { Button } from '../../components/ui/Button'
import { SelectField, TextField } from '../../components/ui/Field'
import { Card } from '../../components/ui/PressableCard'
import { Async, EmptyState, ListSkeleton } from '../../components/ui/States'
import { useToast } from '../../components/ui/Toast'
import { formatDate, todayIso } from '../../lib/format'
import { normaliser } from '../../lib/search'
import { api } from '../../lib/api'
import { dictionary, t } from '../../lib/i18n'
import { haptic } from '../../lib/native/haptics'
import { evaluationSchema, type EvaluationForm } from '../../lib/schemas'
import { useSession } from '../../lib/hooks/session'
import { useCouleursEvaluations } from '../../lib/hooks/couleursEvaluations'
import { useClass, useClassGrades, useClassRoster, useCollegues, useDeleteEvaluation, useMatieresMasquees, usePartagerEvaluation, useRenameEvaluation, useSubmitGrades } from '../../lib/hooks/teacher'
import { Segmented } from '../../components/ui/Segmented'
import type { Grade, TypeEval } from '../../lib/types'

/** id : identifiant de la première note (stable quand l'évaluation est renommée), sert à mémoriser sa couleur. */
interface Evaluation { key: string; id: string; intitule: string; matiere: string; date: string; bareme: number; coefficient: number; type_eval: TypeEval; cree_par: string | null; co_editeurs: string[]; notes: Grade[] }

function grouper(grades: Grade[]): Evaluation[] {
  const map = new Map<string, Evaluation>()
  for (const g of grades) {
    const key = `${g.date}|${g.matiere}|${g.intitule ?? ''}`
    const ev = map.get(key) ?? { key, id: '', intitule: g.intitule ?? g.matiere, matiere: g.matiere, date: g.date, bareme: g.bareme, coefficient: g.coefficient, type_eval: g.type_eval ?? 'SIMPLE', cree_par: null, co_editeurs: [], notes: [] }
    ev.notes.push(g)
    map.set(key, ev)
  }
  for (const ev of map.values()) {
    const premiere = [...ev.notes].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id))[0]!
    ev.id = premiere.id; ev.cree_par = premiere.cree_par ?? null; ev.co_editeurs = premiere.co_editeurs ?? []
  }
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date))
}

// Matières ajoutées par le professeur avec « + » (mémorisées sur l'appareil ; celles déjà utilisées dans la classe reviennent d'elles-mêmes)
const CLE_MATIERES = 'madrassa.matieres'
const lireMatieres = (): string[] => { try { return JSON.parse(localStorage.getItem(CLE_MATIERES) ?? '[]') as string[] } catch { return [] } }
const memoriserMatieres = (m: string[]) => { try { localStorage.setItem(CLE_MATIERES, JSON.stringify(m)) } catch { /* stockage indisponible */ } }
/** « Non précisé » : la note compte dans la moyenne de la matière, sans aller en colonne contrôle continu ni examen. */
const TYPES: { value: TypeEval; label: string }[] = [{ value: 'SIMPLE', label: 'Non précisé' }, { value: 'CONTROLE', label: 'Contrôle continu' }, { value: 'EXAMEN', label: 'Examen' }]
const libelleType = (t?: TypeEval) => (t === 'EXAMEN' ? 'Examen' : t === 'CONTROLE' ? 'Contrôle continu' : 'Type non précisé')
const nombre = (v: string) => Number(v.replace(',', '.').trim())
interface Edition { intitule: string; matiere: string; date: string; bareme: string; coefficient: string; type_eval: TypeEval }

const sansDoublon = (liste: string[]) => {
  const vus = new Set<string>()
  return liste.map((m) => m.trim()).filter((m) => {
    const k = normaliser(m)
    if (!m || vus.has(k)) return false
    vus.add(k); return true
  })
}

export default function GradesPage() {
  const { classId = '' } = useParams()
  const me = useSession()
  const toast = useToast()
  const classe = useClass(classId)
  const roster = useClassRoster(classId)
  const grades = useClassGrades(classId)
  const submitGrades = useSubmitGrades(classId)
  const deleteEvaluation = useDeleteEvaluation(classId)
  const renameEvaluation = useRenameEvaluation(classId)
  const partagerEvaluation = usePartagerEvaluation(classId)
  const collegues = useCollegues()
  const nomCollegue = (id: string | null) => {
    if (!id) return 'un ancien compte'
    if (id === me.real_id) return 'vous'
    const c = collegues.data?.find((x) => x.id === id)
    return c ? [c.prenom, c.nom].filter(Boolean).join(' ') : 'une collègue'
  }
  // Droits (migration 51) : la créatrice, les collègues qu'elle autorise, la direction et l'administrateur modifient ;
  // les autres professeurs consultent seulement.
  const droitsDirection = !me.impersonating && (me.real_role === 'admin' || !!me.compte_ecole || (me.role === 'professeur' && !!me.direction))
  const peutModifier = (ev: Pick<Evaluation, 'cree_par' | 'co_editeurs'>) =>
    !me.impersonating && (droitsDirection || ev.cree_par === me.real_id || ev.co_editeurs.includes(me.real_id))
  const peutGerer = (ev: Pick<Evaluation, 'cree_par'>) => !me.impersonating && (droitsDirection || ev.cree_par === me.real_id)
  // Évaluation ouverte : en lecture seule, ou en modification ; « courante » = ses droits (null = nouvelle évaluation)
  const [lecture, setLecture] = useState(false)
  const [courante, setCourante] = useState<Evaluation | null>(null)
  const [partage, setPartage] = useState<string[] | null>(null)
  const { couleurs, colorer } = useCouleursEvaluations(me.real_id)
  // Modification d'une évaluation enregistrée : intitulé, matière, date, barème, coefficient, contrôle / examen
  const [edition, setEdition] = useState<Edition | null>(null)
  const masqueesSrv = useMatieresMasquees()

  const [creation, setCreation] = useState(false)
  const [evaluation, setEvaluation] = useState<EvaluationForm | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [comments, setComments] = useState<Record<string, string>>({})
  const [absents, setAbsents] = useState<Record<string, boolean>>({})
  const [envoi, setEnvoi] = useState(false)
  // Évaluation déjà enregistrée ouverte pour compléter / corriger : élève -> note existante
  const [existantes, setExistantes] = useState<Record<string, Grade>>({})

  const form = useForm<z.input<typeof evaluationSchema>, unknown, EvaluationForm>({
    resolver: zodResolver(evaluationSchema),
    defaultValues: { intitule: '', matiere: dictionary.grades.subjects[0], date: todayIso(), bareme: '20', coefficient: '1', type_eval: 'SIMPLE' },
  })
  const evaluations = useMemo(() => grouper(grades.data ?? []), [grades.data])
  // Barème proposé : /10 chez les petits, /20 chez les grands (comme leurs bulletins), tant que le professeur n'y a pas touché
  const groupe = classe.data?.groupe
  useEffect(() => {
    if (groupe && !form.formState.dirtyFields.bareme) form.setValue('bareme', groupe === 'PETITS' ? '10' : '20')
  }, [groupe, form])
  const [ajoutees, setAjoutees] = useState<string[]>(lireMatieres)
  const [nouvelle, setNouvelle] = useState<string | null>(null)
  // Matières retirées des suggestions (base : pour ce compte, ou pour tous si retirées par l'admin / le compte école).
  // Les notes et évaluations déjà enregistrées dans ces matières ne sont jamais touchées.
  const masquees = useMemo(() => (masqueesSrv.data ?? []).map((m) => m.matiere), [masqueesSrv.data])
  const pourTous = me.real_role === 'admin' || !!me.compte_ecole
  const matieres = useMemo(() => {
    const cachees = new Set(masquees.map(normaliser))
    return sansDoublon([...dictionary.grades.subjects, ...ajoutees, ...(grades.data ?? []).map((g) => g.matiere)]).filter((m) => !cachees.has(normaliser(m)))
  }, [ajoutees, masquees, grades.data])
  useEffect(() => { if (!creation) setNouvelle(null) }, [creation])
  // La matière ajoutée n'est sélectionnable qu'une fois présente dans la liste (rendu suivant)
  const [aChoisir, setAChoisir] = useState<string | null>(null)
  useEffect(() => {
    if (aChoisir && matieres.includes(aChoisir)) { form.setValue('matiere', aChoisir, { shouldValidate: true }); setAChoisir(null) }
  }, [aChoisir, matieres, form])

  async function retirerMatiere() {
    const m = form.getValues('matiere')
    const nbEval = evaluations.filter((ev) => normaliser(ev.matiere) === normaliser(m)).length
    const portee = pourTous ? 'pour TOUS les comptes de l’appli' : 'de votre liste seulement (les autres professeurs la gardent)'
    if (!m || !window.confirm(`Retirer « ${m} » des matières proposées, ${portee} ?

Les évaluations et les notes déjà enregistrées dans cette matière sont conservées`
      + (nbEval ? ` (${nbEval} évaluation(s) dans cette classe) et restent sur les bulletins.` : ' et restent sur les bulletins.'))) return
    try {
      await api.masquerMatiere(m, true)
      await masqueesSrv.mutate()
      const reste = ajoutees.filter((x) => normaliser(x) !== normaliser(m)); setAjoutees(reste); memoriserMatieres(reste)
      const autre = matieres.find((x) => normaliser(x) !== normaliser(m))
      form.setValue('matiere', autre ?? '', { shouldValidate: true })
      toast.show(`« ${m} » retirée ${pourTous ? 'pour tout le monde' : 'de votre liste'}.`)
    } catch (e) { toast.show((e as Error).message, { tone: 'error' }) }
  }

  function ajouterMatiere() {
    const m = (nouvelle ?? '').trim()
    if (m.length < 2) return
    // Une matière retirée puis ajoutée à nouveau redevient proposée
    const cachee = masquees.find((x) => normaliser(x) === normaliser(m))
    if (cachee) void api.masquerMatiere(cachee, false).then(() => masqueesSrv.mutate()).catch(() => undefined)
    const existante = matieres.find((x) => normaliser(x) === normaliser(m))
    if (!existante) { const liste = [...ajoutees, m]; setAjoutees(liste); memoriserMatieres(liste) }
    setAChoisir(existante ?? m)
    setNouvelle(null)
  }

  const saisies = Object.entries(values).filter(([id, v]) => v.trim() !== '' && !absents[id])
  const nbAbsents = Object.values(absents).filter(Boolean).length
  const invalides = evaluation ? saisies.some(([, v]) => !isValidGrade(v, evaluation.bareme)) : false
  const modification = Object.keys(existantes).length > 0
  // Supprimer et choisir les collègues autorisés : la créatrice et la direction seulement
  const peutSupprimer = modification && !!courante && peutGerer(courante)
  const peutRegler = modification && !!courante && peutModifier(courante)

  function ouvrir(ev: Evaluation, enModification: boolean) {
    setCourante(ev); setLecture(!(enModification && peutModifier(ev)))
    const ex: Record<string, Grade> = {}, v: Record<string, string> = {}, c: Record<string, string> = {}, a: Record<string, boolean> = {}
    for (const g of ev.notes) {
      ex[g.student_id] = g
      if (g.note !== null) v[g.student_id] = String(g.note).replace('.', ',')
      if (g.appreciation) c[g.student_id] = g.appreciation
      if (g.absent) a[g.student_id] = true
    }
    setExistantes(ex); setValues(v); setComments(c); setAbsents(a)
    setEvaluation({ intitule: ev.notes[0]?.intitule ?? ev.intitule, matiere: ev.matiere, date: ev.date, bareme: ev.bareme, coefficient: ev.coefficient, type_eval: ev.type_eval })
  }
  async function supprimerEvaluation() {
    if (!evaluation) return
    const lignes = Object.values(existantes)
    if (!lignes.length || !window.confirm(`Supprimer l'évaluation « ${evaluation.intitule} » du ${formatDate(evaluation.date)} et ses ${lignes.length} ligne(s) ? Cette action est définitive.`)) return
    setEnvoi(true)
    try {
      await deleteEvaluation({ date: evaluation.date, matiere: evaluation.matiere, intitule: lignes[0]!.intitule ?? null })
      haptic.success(); toast.show('Évaluation supprimée.'); fermer()
    } catch (e) {
      haptic.error(); toast.show((e as Error).message, { tone: 'error' })
    } finally { setEnvoi(false) }
  }

  async function renommer() {
    if (!evaluation || !edition) return
    const lignes = Object.values(existantes)
    if (!lignes.length) return
    const bareme = nombre(edition.bareme), coefficient = nombre(edition.coefficient)
    setEnvoi(true)
    try {
      await renameEvaluation({ date: evaluation.date, matiere: evaluation.matiere, intitule: lignes[0]!.intitule ?? null },
        { intitule: edition.intitule, matiere: edition.matiere, date: edition.date, bareme, coefficient, type_eval: edition.type_eval })
      const intitule = edition.intitule.trim() || edition.matiere.trim()
      setEvaluation({ ...evaluation, intitule, matiere: edition.matiere.trim(), date: edition.date, bareme, coefficient, type_eval: edition.type_eval })
      // les notes ouvertes portent désormais le nouveau nom (utile pour enregistrer ou supprimer ensuite)
      setExistantes(Object.fromEntries(Object.entries(existantes).map(([k, g]) => [k, { ...g, intitule: edition.intitule.trim() || null, matiere: edition.matiere.trim(), date: edition.date, bareme, coefficient, type_eval: edition.type_eval }])))
      setEdition(null); haptic.success(); toast.show('Évaluation modifiée, notes conservées.')
    } catch (e) {
      haptic.error(); toast.show((e as Error).message, { tone: 'error' })
    } finally { setEnvoi(false) }
  }

  function fermer() { setEdition(null); setPartage(null); setEvaluation(null); setCourante(null); setLecture(false); setValues({}); setComments({}); setAbsents({}); setExistantes({}) }

  async function enregistrerPartage() {
    if (!evaluation || partage === null) return
    const lignes = Object.values(existantes)
    if (!lignes.length) return
    setEnvoi(true)
    try {
      await partagerEvaluation({ date: evaluation.date, matiere: evaluation.matiere, intitule: lignes[0]!.intitule ?? null }, partage)
      if (courante) setCourante({ ...courante, co_editeurs: partage })
      setPartage(null); haptic.success()
      toast.show(partage.length ? `${partage.length} collègue(s) peuvent modifier cette évaluation.` : 'Vous seul(e) et la direction pouvez modifier cette évaluation.')
    } catch (e) {
      haptic.error(); toast.show((e as Error).message, { tone: 'error' })
    } finally { setEnvoi(false) }
  }

  async function enregistrer() {
    if (!evaluation || !roster.data) return
    setEnvoi(true)
    try {
      // Tous les élèves de la classe sont enregistrés : champ vide = non noté
      const entries = roster.data.map((s) => {
        const absent = !!absents[s.id]
        const v = absent ? '' : (values[s.id] ?? '').trim()
        return { id: existantes[s.id]?.id, student_id: s.id, note: v === '' ? null : Number(v.replace(',', '.')), absent, appreciation: comments[s.id]?.trim() || null }
      }).filter((e) => {
        const g = e.id ? existantes[e.student_id] : undefined
        return !g || g.note !== e.note || !!g.absent !== e.absent || (g.appreciation ?? null) !== e.appreciation
      })
      await submitGrades(evaluation, entries)
      haptic.success()
      toast.show(t('grades.saved'))
      fermer()
    } catch (e) {
      haptic.error()
      toast.show((e as Error).message, { tone: 'error' })
    } finally {
      setEnvoi(false)
    }
  }

  // Contrôles du formulaire de modification
  const baremeInvalide = !!edition && !(nombre(edition.bareme) > 0 && nombre(edition.bareme) <= 100)
  const coefInvalide = !!edition && !(nombre(edition.coefficient) > 0 && nombre(edition.coefficient) <= 10)
  const notesSaisies = Object.values(existantes).map((g) => g.note).filter((n): n is number => n !== null)
  const noteMax = notesSaisies.length ? Math.max(...notesSaisies) : null

  // Consultation (lecture seule)
  if (evaluation && lecture) {
    const parEleve = new Map(Object.values(existantes).map((g) => [g.student_id, g]))
    return (
      <>
        <TopBar title={evaluation.intitule} back={`/classes/${classId}/grades`}
          subtitle={`${evaluation.matiere} · ${libelleType(evaluation.type_eval)} · ${formatDate(evaluation.date)} · /${evaluation.bareme} · coef. ${evaluation.coefficient}`}
          actions={courante && peutModifier(courante) ? (
            <Button variant="ghost" size="sm" className="me-1" onClick={() => setLecture(false)}><Pencil aria-hidden size={18} />Modifier</Button>) : undefined} />
        <div className="mx-auto max-w-2xl space-y-2 px-4 lg:mx-0 lg:px-8">
          <p className="flex items-center gap-1.5 text-xs text-muted"><Eye aria-hidden size={14} />
            Créée par {nomCollegue(courante?.cree_par ?? null)}{courante && !peutModifier(courante) ? ' · consultation seulement' : ''}</p>
          <Async {...roster} onRetry={() => void roster.mutate()} skeleton={<ListSkeleton rows={8} />}>
            {(list) => (
              <ul className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
                {list.map((e) => {
                  const g = parEleve.get(e.id)
                  return (
                    <li key={e.id} className="flex items-start gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="break-words font-medium">{e.prenom} {e.nom}</div>
                        {g?.appreciation && <div className="text-sm text-muted">{g.appreciation}</div>}
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {g?.absent ? 'abs' : g?.note != null ? `${String(g.note).replace('.', ',')} / ${evaluation.bareme}` : <span className="font-normal text-muted">—</span>}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </Async>
        </div>
      </>
    )
  }

  // Mode saisie
  if (evaluation) {
    return (
      <>
        <TopBar title={evaluation.intitule} back={`/classes/${classId}/grades`}
          subtitle={`${evaluation.matiere} · ${libelleType(evaluation.type_eval)} · ${formatDate(evaluation.date)} · /${evaluation.bareme} · coef. ${evaluation.coefficient}`}
          actions={peutRegler ? (<>
            {peutSupprimer && courante && (
              <Button variant="ghost" size="sm" aria-label="Collègues autorisés à modifier" title="Collègues autorisés à modifier" disabled={envoi}
                onClick={() => setPartage([...courante.co_editeurs])}>
                <UserPlus aria-hidden size={18} /><span className="hidden sm:inline">Collègues{courante.co_editeurs.length ? ` (${courante.co_editeurs.length})` : ''}</span>
              </Button>)}
            <Button variant="ghost" size="sm" aria-label="Modifier l’évaluation (intitulé, matière, date, barème, coefficient, type)" disabled={envoi}
              onClick={() => setEdition({ intitule: Object.values(existantes)[0]?.intitule ?? '', matiere: evaluation.matiere, date: evaluation.date,
                bareme: String(evaluation.bareme).replace('.', ','), coefficient: String(evaluation.coefficient).replace('.', ','), type_eval: evaluation.type_eval ?? 'SIMPLE' })}>
              <Pencil aria-hidden size={18} /><span className="hidden sm:inline">Modifier</span>
            </Button>
            {peutSupprimer && (
              <Button variant="ghost" size="sm" className="me-1 text-danger" aria-label="Supprimer l’évaluation" disabled={envoi} onClick={() => void supprimerEvaluation()}>
                <Trash2 aria-hidden size={18} /><span className="hidden sm:inline">Supprimer l’évaluation</span>
              </Button>)}</>) : undefined} />
        <div className="mx-auto lg:mx-0 max-w-2xl px-3 lg:px-8">
          <p className="mb-2 px-1 text-xs text-muted">Un champ laissé vide est enregistré « non noté ». Cochez « Abs. » pour un élève absent : « abs » sur le bulletin.</p>
          <Async {...roster} onRetry={() => void roster.mutate()} skeleton={<ListSkeleton rows={8} />}>
            {(list) => (
              <GradeEntryTable roster={list} bareme={evaluation.bareme} values={values} comments={comments} absents={absents}
                onAbsent={(id, a) => setAbsents((s) => ({ ...s, [id]: a }))}
                onValue={(id, v) => setValues((s) => ({ ...s, [id]: v }))} onComment={(id, v) => setComments((s) => ({ ...s, [id]: v }))} />
            )}
          </Async>
        </div>
        <ActionBar>
          <div className="contents">
            <Button variant="secondary" size="lg" onClick={fermer}>{t('common.cancel')}</Button>
            <Button size="lg" className="flex-1" disabled={!roster.data || invalides || envoi || me.impersonating} onClick={() => void enregistrer()}>
              {me.impersonating ? t('common.readOnly') : (modification ? `Mettre à jour (${saisies.length} notés)` : t('grades.saveGrades', { n: saisies.length })) + (nbAbsents ? ` · ${nbAbsents} abs.` : '')}
            </Button>
          </div>
        </ActionBar>
        <BottomSheet open={!!edition} onOpenChange={(o) => { if (!o) setEdition(null) }} title="Modifier l’évaluation"
          description="Intitulé, matière, barème, coefficient, contrôle ou examen, date : les notes déjà saisies sont conservées.">
          {edition && (
            <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); void renommer() }}>
              <TextField label={t('grades.label')} value={edition.intitule} maxLength={120}
                onChange={(e) => setEdition({ ...edition, intitule: e.target.value })} />
              <SelectField label={t('grades.subject')} value={edition.matiere} onChange={(e) => setEdition({ ...edition, matiere: e.target.value })}>
                {sansDoublon([edition.matiere, ...matieres]).map((m) => <option key={m}>{m}</option>)}
              </SelectField>
              <div className="grid grid-cols-2 gap-3">
                <TextField label={t('grades.outOf')} inputMode="decimal" value={edition.bareme} error={baremeInvalide ? 'Barème entre 0 et 100' : undefined}
                  onChange={(e) => setEdition({ ...edition, bareme: e.target.value })} />
                <TextField label={t('grades.coefficient')} inputMode="decimal" value={edition.coefficient} error={coefInvalide ? 'Coefficient entre 0 et 10' : undefined}
                  onChange={(e) => setEdition({ ...edition, coefficient: e.target.value })} />
              </div>
              {noteMax !== null && !baremeInvalide && nombre(edition.bareme) < noteMax && (
                <p className="text-sm text-danger">Une note saisie ({String(noteMax).replace('.', ',')}) dépasse ce barème : corrigez-la d’abord.</p>)}
              <Segmented label="Type d’évaluation" value={edition.type_eval} onChange={(v) => setEdition({ ...edition, type_eval: v })} options={TYPES} className="w-full" />
              <TextField label={t('grades.date')} type="date" max={todayIso()} value={edition.date}
                onChange={(e) => setEdition({ ...edition, date: e.target.value })} />
              <Button type="submit" size="lg" block disabled={envoi || !edition.matiere.trim() || !edition.date || baremeInvalide || coefInvalide
                || (noteMax !== null && nombre(edition.bareme) < noteMax)}>Enregistrer les modifications</Button>
            </form>
          )}
        </BottomSheet>
        <BottomSheet open={partage !== null} onOpenChange={(o) => { if (!o) setPartage(null) }} title="Collègues autorisés"
          description="Les collègues cochées peuvent modifier cette évaluation (notes, barème, coefficient…). Les autres la consultent seulement. La direction garde toujours la main.">
          {partage !== null && (
            <div className="space-y-3">
              <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto rounded-2xl ring-1 ring-line">
                {(collegues.data ?? []).filter((c) => c.id !== courante?.cree_par).map((c) => (
                  <li key={c.id}>
                    <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3">
                      <input type="checkbox" className="size-5 accent-[var(--color-primary)]" checked={partage.includes(c.id)}
                        onChange={(e) => setPartage(e.target.checked ? [...partage, c.id] : partage.filter((x) => x !== c.id))} />
                      <span>{[c.prenom, c.nom].filter(Boolean).join(' ')}</span>
                    </label>
                  </li>
                ))}
                {!collegues.data?.length && <li className="p-3 text-sm text-muted">{collegues.isLoading ? 'Chargement…' : 'Aucune collègue trouvée.'}</li>}
              </ul>
              <Button size="lg" block disabled={envoi} onClick={() => void enregistrerPartage()}>Enregistrer</Button>
            </div>
          )}
        </BottomSheet>
      </>
    )
  }

  return (
    <>
      <TopBar title={`${t('nav.grades')} — ${classe.data?.nom_classe ?? ''}`} back={`/classes/${classId}`} />
      <div className="mx-auto lg:mx-0 max-w-2xl space-y-3 px-4 lg:px-8">
        <Button size="lg" block onClick={() => setCreation(true)}><Plus aria-hidden size={20} />{t('grades.newEval')}</Button>
        <h2 className="pt-2 text-sm font-semibold text-muted">{t('grades.history')}</h2>
        <Async {...grades} onRetry={() => void grades.mutate()} skeleton={<ListSkeleton rows={3} height="h-20" />}
          isEmpty={(d) => d.length === 0} empty={<EmptyState icon={NotebookPen} title={t('grades.noEval')} />}>
          {() => evaluations.map((ev) => {
            const notes = ev.notes.map((n) => n.note).filter((n): n is number => n !== null)
            const moy = notes.length ? notes.reduce((a, b) => a + b, 0) / notes.length : null
            const abs = ev.notes.filter((n) => n.absent).length
            const couleur = couleurs[ev.id]
            const modifiable = peutModifier(ev)
            return (
              <Card key={ev.key} className="!p-0 overflow-hidden"
                style={couleur ? { background: `color-mix(in srgb, ${couleur} var(--mix-couleur-classe), var(--color-surface))`, borderInlineStart: `6px solid color-mix(in srgb, ${couleur} 100%, #000 18%)` } : undefined}>
                {/* Infos sur toute la largeur, actions sur une ligne dessous : rien ne s'écrase sur les petits écrans ni avec un grand texte */}
                <button type="button" onClick={() => ouvrir(ev, false)} className="flex w-full items-start gap-2 px-4 pt-3 pb-2 text-start"
                  aria-label={`${ev.intitule} : voir les notes`}>
                  <div className="min-w-0 flex-1">
                    <div className="break-words font-semibold">{ev.intitule}</div>
                    <div className="text-sm text-muted">{[ev.matiere, ev.type_eval === 'SIMPLE' ? null : libelleType(ev.type_eval), formatDate(ev.date), `/${ev.bareme}`, `coef. ${ev.coefficient}`].filter(Boolean).join(' · ')}</div>
                    <div className="text-xs text-muted">{notes.length} noté{notes.length > 1 ? 's' : ''} sur {roster.data?.length ?? ev.notes.length}{abs ? ` · ${abs} abs.` : ''} · par {nomCollegue(ev.cree_par)}{ev.co_editeurs.length ? ` (+${ev.co_editeurs.length})` : ''}</div>
                  </div>
                  <ChevronRight aria-hidden size={18} className="mt-1 shrink-0 text-muted rtl:rotate-180" />
                </button>
                <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
                  {moy !== null && <Badge tone="primary">{t('grades.average')} {moy.toFixed(1).replace('.', ',')}/{ev.bareme}</Badge>}
                  <div className="ms-auto flex items-center gap-1">
                    {modifiable && (
                      <Button variant="secondary" size="sm" onClick={() => ouvrir(ev, true)} aria-label={`Modifier « ${ev.intitule} »`}>
                        <Pencil aria-hidden size={15} />Modifier
                      </Button>)}
                    <PastilleCouleur couleur={couleur} libelle={ev.intitule} onChange={(hex) => colorer(ev.id, hex)} />
                  </div>
                </div>
              </Card>
            )
          })}
        </Async>
      </div>

      <BottomSheet open={creation} onOpenChange={setCreation} title={t('grades.newEval')} description={classe.data?.nom_classe}>
        <form noValidate className="grid grid-cols-2 gap-3" onSubmit={form.handleSubmit((v) => { setExistantes({}); setValues({}); setComments({}); setAbsents({}); setCourante(null); setLecture(false); setEvaluation(v); setCreation(false) })}>
          <div className="col-span-2">
            <TextField label={t('grades.label')} placeholder="Ex. Récitation sourate Al-Mulk" error={form.formState.errors.intitule?.message} {...form.register('intitule')} />
          </div>
          <div className="col-span-2 space-y-2">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <SelectField label={t('grades.subject')} error={form.formState.errors.matiere?.message} {...form.register('matiere')}>
                  {matieres.map((m) => <option key={m}>{m}</option>)}
                </SelectField>
              </div>
              <Button type="button" variant="secondary" aria-label={t('grades.addSubject')} title={t('grades.addSubject')}
                className="h-12 w-12 shrink-0 !px-0" onClick={() => setNouvelle(nouvelle === null ? '' : null)}>
                <Plus aria-hidden size={22} />
              </Button>
              <Button type="button" variant="secondary" aria-label="Retirer cette matière de la liste" title="Retirer cette matière de la liste"
                className="h-12 w-12 shrink-0 !px-0 text-danger" disabled={matieres.length <= 1} onClick={() => void retirerMatiere()}>
                <X aria-hidden size={22} />
              </Button>
            </div>
            {nouvelle !== null && (
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <TextField label={t('grades.newSubject')} placeholder={t('grades.newSubjectPlaceholder')} autoFocus value={nouvelle}
                    onChange={(e) => setNouvelle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouterMatiere() } }} />
                </div>
                <Button type="button" className="h-12 shrink-0" disabled={nouvelle.trim().length < 2} onClick={ajouterMatiere}>
                  <Check aria-hidden size={18} />{t('common.add')}
                </Button>
              </div>
            )}
          </div>
          <div className="col-span-2">
            <Segmented label="Type d’évaluation" value={form.watch('type_eval') ?? 'SIMPLE'} onChange={(v) => form.setValue('type_eval', v)} options={TYPES} className="w-full" />
          </div>
          <TextField label={t('grades.outOf')} inputMode="decimal" error={form.formState.errors.bareme?.message} {...form.register('bareme')} />
          <TextField label={t('grades.coefficient')} inputMode="decimal" error={form.formState.errors.coefficient?.message} {...form.register('coefficient')} />
          <div className="col-span-2"><TextField label={t('grades.date')} type="date" max={todayIso()} {...form.register('date')} /></div>
          <Button type="submit" size="lg" block className="col-span-2">{t('teacher.enterGrades')}</Button>
        </form>
      </BottomSheet>
    </>
  )
}
