import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync, readdirSync } from 'node:fs'

const MIG = new URL('../migrations', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const db = new PGlite({ extensions: { pg_trgm, pgcrypto } })

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
  create publication supabase_realtime;
  -- Comme Supabase : droits accordés PAR DÉFAUT à anon/authenticated sur tout nouvel objet (avant les migrations)
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`)
for (const f of readdirSync(MIG).sort()) {
  try { await db.exec(readFileSync(`${MIG}/${f}`, 'utf8')); console.log('OK migration', f) }
  catch (e) { console.error('ÉCHEC migration', f, e.message); process.exit(1) }
}
await db.exec(`
  grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
`)

const U = {
  admin: '00000000-0000-0000-0000-000000000001', sec: '00000000-0000-0000-0000-000000000002',
  prof: '00000000-0000-0000-0000-000000000003', prof2: '00000000-0000-0000-0000-000000000004',
  famA: '00000000-0000-0000-0000-000000000005', famB: '00000000-0000-0000-0000-000000000006',
}
const F = { A: '10000000-0000-0000-0000-00000000000a', B: '10000000-0000-0000-0000-00000000000b' }
const S = { a1: '20000000-0000-0000-0000-0000000000a1', a2: '20000000-0000-0000-0000-0000000000a2', b1: '20000000-0000-0000-0000-0000000000b1' }
const C = { c1: '30000000-0000-0000-0000-0000000000c1', c2: '30000000-0000-0000-0000-0000000000c2' }

await db.exec(`
  insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(',')};
  insert into families (id, nom_famille, resp1_nom, resp1_prenom, resp1_lien, resp1_tel) values
    ('${F.A}', 'ALPHA', 'ALPHA', 'Ali', 'PERE', '0611111111'), ('${F.B}', 'BETA', 'BETA', 'Bea', 'MERE', '0622222222');
  insert into profiles (id, role, nom, family_id) values
    ('${U.admin}', 'admin', 'Admin', null), ('${U.sec}', 'secretariat', 'Sec', null),
    ('${U.prof}', 'professeur', 'Prof', null), ('${U.prof2}', 'professeur', 'Prof2', null),
    ('${U.famA}', 'famille', 'ALPHA', '${F.A}'), ('${U.famB}', 'famille', 'BETA', '${F.B}');
  insert into students (id, family_id, nom, prenom, date_naissance) values
    ('${S.a1}', '${F.A}', 'ALPHA', 'Amine', '2015-01-01'), ('${S.a2}', '${F.A}', 'ALPHA', 'Aya', '2017-01-01'),
    ('${S.b1}', '${F.B}', 'BETA', 'Bilal', '2016-01-01');
  insert into classes (id, nom_classe, annee_scolaire, teacher_id) values
    ('${C.c1}', 'Débutant 1', '2026-2027', '${U.prof}'), ('${C.c2}', 'Coran 3', '2026-2027', '${U.prof2}');
  insert into class_students values ('${C.c1}', '${S.a1}'), ('${C.c2}', '${S.a2}'), ('${C.c2}', '${S.b1}');
`)

let echecs = 0
// Par défaut la session a validé la double authentification (aal2) ; asAal1 simule le mot de passe seul.
async function as(uid, sql, params, aal = 'aal2') {
  await db.exec(`set role authenticated; select set_config('request.jwt.sub', '${uid}', false); select set_config('request.jwt.claims', '{"aal":"${aal}"}', false);`)
  try { return await db.query(sql, params) } finally { await db.exec(`reset role; select set_config('request.jwt.sub', '', false)`) }
}
async function ok(nom, fn) {
  try { const r = await fn(); if (r === false) throw new Error('assertion fausse'); console.log('  ✓', nom) }
  catch (e) { echecs++; console.log('  ✗', nom, '→', e.message) }
}
async function refuse(nom, fn) {
  try { await fn(); echecs++; console.log('  ✗', nom, '→ aurait dû être refusé') }
  catch (e) { console.log('  ✓', nom, `(refusé : ${e.message.slice(0, 70)})`) }
}
const n = (r) => r.rows.length

console.log('\nFamille')
await ok('voit seulement ses 2 enfants', async () => n(await as(U.famA, 'select * from students')) === 2)
await ok('voit seulement sa famille', async () => n(await as(U.famA, 'select * from families')) === 1)
await ok('UPDATE direct de sa fiche sans effet', async () => (await as(U.famA, `update families set resp1_tel='x'`)).affectedRows === 0)
await ok('demande de modif de SA fiche acceptée', async () =>
  n(await as(U.famA, `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('family','MODIFICATION','${F.A}','{"resp1_tel":"0699999999","nom_famille":"PIRATE"}') returning *`)) === 1)
await refuse('demande sur la fiche d\'une AUTRE famille', () =>
  as(U.famA, `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('family','MODIFICATION','${F.B}','{}')`))
await refuse('auto-approbation', async () => {
  const r = await as(U.famA, `update pending_changes set statut='APPROUVE'`)
  if (r.affectedRows === 0) throw new Error('0 ligne modifiée')
})

console.log('\nProfesseur')
await ok('voit les élèves inscrits dans les classes (3 : chaque prof choisit sa classe à l\'appel)', async () => n(await as(U.prof, 'select * from students')) === 3)
await ok('lit les fiches des familles ayant un élève inscrit (2)', async () => n(await as(U.prof, 'select * from families')) === 2)
await ok('liste de classe : noms + téléphones des parents de SES élèves', async () => {
  const r = await as(U.prof, `select * from roster_classe('${C.c1}')`)
  return r.rows.length === 1 && r.rows[0].family.resp1_tel === '0611111111' && 'adresse_postale' in r.rows[0].family
})
await ok('liste d\'une autre classe : visible (plusieurs profs par classe)', async () => n(await as(U.prof, `select * from roster_classe('${C.c2}')`)) === 2)
await ok('pointe son élève (upsert x2)', async () => {
  const q = `insert into attendance (student_id, class_id, date_seance, statut) values ('${S.a1}','${C.c1}','2026-10-10',$1)
             on conflict (student_id, class_id, date_seance, creneau) do update set statut = excluded.statut`
  await as(U.prof, q, ['PRESENT']); await as(U.prof, q, ['RETARD'])
  return (await db.query(`select statut from attendance`)).rows[0].statut === 'RETARD'
})
await refuse('pointe un élève qui n\'est pas inscrit dans cette classe', () =>
  as(U.prof, `insert into attendance (student_id, class_id, date_seance, statut) values ('${S.b1}','${C.c1}','2026-10-10','PRESENT')`))
await ok('demande de transfert c1 → c2', async () =>
  n(await as(U.prof, `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('class_student','TRANSFERT_CLASSE','${S.a1}','{"class_id":"${C.c1}","to_class_id":"${C.c2}"}') returning *`)) === 1)
await ok('demande d\'ajout d\'un nouvel élève', async () =>
  n(await as(U.prof, `insert into pending_changes (table_cible, action, donnees_proposees) values ('student','CREATION','{"class_id":"${C.c1}","nom":"GAMMA","prenom":"Gil","famille":{"nom_famille":"GAMMA","resp1_prenom":"Gus","resp1_tel":"0633333333"}}') returning *`)) === 1)
await refuse('une famille ne peut pas demander un retrait de classe', () =>
  as(U.famB,`insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('class_student','SUPPRESSION','${S.b1}','{"class_id":"${C.c2}"}')`))
await ok('auteur et rôle forcés par le trigger', async () => {
  const r = await db.query(`select distinct auteur_id, role_auteur from pending_changes where role_auteur='professeur'`)
  return r.rows.length === 1 && r.rows[0].auteur_id === U.prof
})

console.log('\nAdmin : validation')
const ids = (await db.query(`select id, table_cible, action from pending_changes order by date_demande`)).rows
for (const d of ids) {
  await ok(`approuver ${d.table_cible}/${d.action}`, () => as(U.admin, `select * from decider_demande($1, 'APPROUVE')`, [d.id]))
}
await ok('liste blanche : tel modifié, nom_famille PAS modifié', async () => {
  const r = (await db.query(`select nom_famille, resp1_tel from families where id='${F.A}'`)).rows[0]
  return r.nom_famille === 'ALPHA' && r.resp1_tel === '0699999999'
})
await ok('transfert appliqué (a1 en c2, plus en c1)', async () =>
  n(await db.query(`select * from class_students where student_id='${S.a1}' and class_id='${C.c2}'`)) === 1
  && n(await db.query(`select * from class_students where student_id='${S.a1}' and class_id='${C.c1}'`)) === 0)
await ok('nouvel élève + nouvelle famille créés et inscrits', async () =>
  n(await db.query(`select * from students s join class_students cs on cs.student_id = s.id where s.prenom='Gil' and cs.class_id='${C.c1}'`)) === 1)
await refuse('re-décider une demande traitée', () => as(U.admin, `select * from decider_demande($1, 'REJETE')`, [ids[0].id]))
await refuse('secrétariat ne peut pas approuver', async () => {
  await as(U.famB, `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('family','MODIFICATION','${F.B}','{"email_principal":"b@b.fr"}')`)
  const id = (await db.query(`select id from pending_changes where statut='EN_ATTENTE'`)).rows[0].id
  await as(U.sec, `select * from decider_demande($1, 'APPROUVE')`, [id])
})

console.log('\nFinances')
await ok('calculer_cotisations (admin)', async () => (await as(U.admin, `select calculer_cotisations('2026-2027') as n`)).rows[0].n === 3)
const du = async (fid) => Number((await db.query(`select montant_du from cotisations where family_id='${fid}' and annee_scolaire='2026-2027'`)).rows[0]?.montant_du)
await ok('cotisation automatique : famille A (2 enfants) = 340', async () => (await du(F.A)) === 340)
await ok('cotisation automatique : famille B (1 enfant) = 170', async () => (await du(F.B)) === 170)
let pid
await ok('secrétariat encaisse 100 €, reçu généré', async () => {
  const r = await as(U.sec, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom) values ('${F.A}','2026-2027',100,'ESPECES','') returning *`)
  pid = r.rows[0].id
  return /^R2026-\d{5}$/.test(r.rows[0].reference_recu) && r.rows[0].encaisse_par_nom === 'Sec'
})
await refuse('famille ne peut pas saisir de paiement', () =>
  as(U.famA, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom) values ('${F.A}','2026-2027',100,'ESPECES','x')`))
await ok('UPDATE direct du montant sans effet (même admin)', async () => (await as(U.admin, `update payments set montant = 1 where id='${pid}'`)).affectedRows === 0)
await ok('annulation directe sans effet', async () => (await as(U.admin, `update payments set annule = true, annule_motif = 'x' where id='${pid}'`)).affectedRows === 0)
await ok('solde famille A vu par elle-même = 240', async () => {
  const r = await as(U.famA, 'select * from family_balance')
  return r.rows.length === 1 && Number(r.rows[0].solde) === 240
})
await ok('famille B ne voit pas les paiements de A', async () => n(await as(U.famB, 'select * from payments')) === 0)

console.log('\nMode test (impersonation)')
await refuse('un prof ne peut pas usurper', () => as(U.prof, `select start_impersonation('${U.famA}')`))
await refuse('l\'admin ne peut pas usurper un admin', () => as(U.admin, `select start_impersonation('${U.admin}')`))
await ok('admin → famille A : whoami = famille', async () => {
  const r = await as(U.admin, `select start_impersonation('${U.famA}') as w`)
  return r.rows[0].w.role === 'famille' && r.rows[0].w.impersonating === true && r.rows[0].w.real_role === 'admin'
})
await ok('pendant le test : ne voit que les 2 enfants de A', async () => n(await as(U.admin, 'select * from students where statut=\'ACTIF\'')) === 2)
await refuse('pendant le test : écriture interdite (paiement)', () =>
  as(U.admin, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom) values ('${F.A}','2026-2027',5,'ESPECES','x')`))
await refuse('pendant le test : demande au nom de la famille interdite', () =>
  as(U.admin, `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('family','MODIFICATION','${F.A}','{}')`))
await ok('fin du test : l\'admin retrouve tout', async () => {
  await as(U.admin, 'select stop_impersonation()')
  return n(await as(U.admin, 'select * from students')) === 4
})
await ok('audit tracé', async () => n(await db.query(`select * from audit_log where action like 'IMPERSONATION%'`)) === 2)

console.log('\nCompléments UX (migration 4)')
await ok('retard avec minutes enregistré', async () => {
  await as(U.prof, `insert into attendance (student_id, class_id, date_seance, statut, minutes_retard) values ('${S.a2}','${C.c2}','2026-10-11','RETARD',10)`).catch(() => null)
  await db.query(`update classes set teacher_id='${U.prof}' where id='${C.c2}'`)
  const r = await as(U.prof, `insert into attendance (student_id, class_id, date_seance, statut, minutes_retard) values ('${S.a2}','${C.c2}','2026-10-12','RETARD',10) returning minutes_retard`)
  return r.rows[0].minutes_retard === 10
})
await ok('note avec barème 10 et coefficient 2', async () =>
  n(await as(U.prof, `insert into grades (student_id, class_id, matiere, intitule, note, bareme, coefficient) values ('${S.a2}','${C.c2}','Lecture','Dictée',8.5,10,2) returning *`)) === 1)
await refuse('note supérieure au barème', () =>
  as(U.prof, `insert into grades (student_id, class_id, matiere, note, bareme) values ('${S.a2}','${C.c2}','Lecture',12,10)`))
await refuse('refus sans commentaire', async () => {
  await as(U.famA, `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('family','MODIFICATION','${F.A}','{"adresse_postale":"x"}')`)
  const id = (await db.query(`select id from pending_changes where statut='EN_ATTENTE' and record_id='${F.A}'`)).rows[0].id
  await as(U.admin, `select * from decider_demande($1, 'REJETE', '  ')`, [id])
})
await ok('refus avec commentaire', async () => {
  const id = (await db.query(`select id from pending_changes where statut='EN_ATTENTE' and record_id='${F.A}'`)).rows[0].id
  const r = await as(U.admin, `select * from decider_demande($1, 'REJETE', 'Adresse incomplète')`, [id])
  return r.rows[0].motif_rejet === 'Adresse incomplète'
})
await ok('stats_admin (admin)', async () => {
  const s = (await as(U.admin, 'select stats_admin() as s')).rows[0].s
  return s.eleves_actifs === 4 && Number(s.reste_a_recouvrer) > 0 && Array.isArray(s.encaissements_par_mois)
})
await refuse('stats_admin interdit au secrétariat', () => as(U.sec, 'select stats_admin()'))
console.log('\nBarème forfaitaire et import (migration 5)')
await ok('3 enfants = 510, 4 = 660, 5 = 660 (plafond « 4 et + »)', async () => {
  const r = []
  for (const p of ['Cy', 'Dan', 'Eva']) {
    await as(U.sec, `insert into students (family_id, nom, prenom) values ('${F.A}', 'ALPHA', '${p}')`)
    r.push(await du(F.A))
  }
  return r.join(',') === '510,660,660'
})
await ok('radiation de 2 élèves → recalcul (3 actifs = 510)', async () => {
  await as(U.sec, `update students set statut='ARCHIVE' where family_id='${F.A}' and prenom in ('Dan','Eva')`)
  return (await du(F.A)) === 510
})
await ok('modification du barème → recalcul global', async () => {
  await as(U.admin, `update bareme_cotisation set montant = 500 where annee_scolaire='2026-2027' and nb_enfants = 3`)
  const ok3 = (await du(F.A)) === 500
  await as(U.admin, `update bareme_cotisation set montant = 510 where annee_scolaire='2026-2027' and nb_enfants = 3`)
  return ok3 && (await du(F.A)) === 510
})
await refuse('barème modifiable seulement par l\'admin', async () => {
  const r = await as(U.sec, `update bareme_cotisation set montant = 1`)
  if (r.affectedRows === 0) throw new Error('0 ligne modifiée')
})
await db.query(`insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f1')`)
await db.query(`insert into profiles (id, role, nom, email) values ('00000000-0000-0000-0000-0000000000f1', 'professeur', 'Prof3', 'prof3@ecole.fr')`)
const payload = {
  familles: [
    { code: 'F100', nom_famille: 'delta', resp1_prenom: 'Dina', resp1_lien: 'MERE', resp1_tel: '0612121212', email: 'Delta@Exemple.fr' },
    { code: 'F101', nom_famille: 'epsilon', resp1_prenom: 'Eli', resp1_tel: '0613131313' },
  ],
  classes: [{ nom: 'Arabe 1', prof_email: 'PROF3@ecole.fr', jour: '6', debut: '09:00', fin: '12:00' }, { nom: 'Coran 2', prof_email: 'inconnu@x.fr' }],
  eleves: [
    { code_famille: 'F100', prenom: 'Dalia', date_naissance: '2016-02-01', genre: 'F', classe: 'Arabe 1' },
    { code_famille: 'F100', prenom: 'Driss', classe: 'arabe 1' },
    { code_famille: 'F101', prenom: 'Emir', classe: 'Classe fantôme' },
    { code_famille: 'F999', prenom: 'Orphelin' },
  ],
}
let imp
await ok('import Excel (admin) : familles, classes, élèves, inscriptions', async () => {
  imp = (await as(U.admin, 'select importer_donnees($1::jsonb) as r', [JSON.stringify(payload)])).rows[0].r
  return imp.familles === 2 && imp.classes === 2 && imp.eleves_crees === 3 && imp.inscriptions === 2
})
await ok('import : 3 avertissements (prof inconnu, classe inconnue, famille inconnue)', async () => imp.avertissements.length === 3)
await ok('import : prof rattaché par e-mail, nom en majuscules, e-mail en minuscules', async () => {
  const c = (await db.query(`select teacher_id from classes where nom_classe='Arabe 1'`)).rows[0]
  const f = (await db.query(`select nom_famille, email_principal from families where code_famille='F100'`)).rows[0]
  return c.teacher_id === '00000000-0000-0000-0000-0000000000f1' && f.nom_famille === 'DELTA' && f.email_principal === 'delta@exemple.fr'
})
await ok('import : cotisation automatique (DELTA, 2 enfants = 340)', async () => (await du(imp.codes.F100)) === 340)
await ok('ré-import identique : aucun doublon', async () => {
  const r = (await as(U.admin, 'select importer_donnees($1::jsonb) as r', [JSON.stringify(payload)])).rows[0].r
  const nb = (await db.query(`select count(*)::int as n from students where family_id = '${imp.codes.F100}'`)).rows[0].n
  return r.eleves_crees === 0 && r.eleves_mis_a_jour === 3 && nb === 2
})
await refuse('import interdit au secrétariat', () => as(U.sec, 'select importer_donnees($1::jsonb)', [JSON.stringify(payload)]))

console.log('\nAccents et noms multiples (migration 6)')
await ok('sans_accents : Inès = ines, Aïcha = aicha, EL-AMRANI = el amrani, Œuvre = oeuvre', async () => {
  const r = (await db.query(`select sans_accents('Inès') a, sans_accents('Aïcha') b, sans_accents('EL-AMRANI') c, sans_accents('Œuvre') d, sans_accents('BENALI / DIALLO') e`)).rows[0]
  return r.a === 'ines' && r.b === 'aicha' && r.c === 'el amrani' && r.d === 'oeuvre' && r.e === 'benali diallo'
})
const foyer = {
  familles: [{ code: 'F200', nom_famille: 'BENALI / DIALLO', resp1_prenom: 'Karim', resp1_nom: 'BENALI', resp1_lien: 'PERE', resp1_tel: '0600000001',
    resp2_prenom: 'Awa', resp2_nom: 'DIALLO', resp2_lien: 'MERE', resp2_tel: '0600000002' }],
  classes: [{ nom: 'Coran Niveau 1' }],
  eleves: [{ code_famille: 'F200', prenom: 'Inès', classe: 'Coran Niveau 1' }, { code_famille: 'F200', prenom: 'Moussa', nom: 'DIALLO', classe: 'coran niveau 1' }],
}
let r200
await ok('foyer à noms multiples : enfant sans nom → nom du responsable 1 (BENALI), pas « BENALI / DIALLO »', async () => {
  r200 = (await as(U.admin, 'select importer_donnees($1::jsonb) as r', [JSON.stringify(foyer)])).rows[0].r
  const rows = (await db.query(`select prenom, nom from students where family_id = '${r200.codes.F200}' order by prenom`)).rows
  return rows.length === 2 && rows[0].nom === 'BENALI' && rows[1].nom === 'DIALLO'
})
await ok('« coran niveau 1 » rattaché à la classe « Coran Niveau 1 » (2 inscrits, pas de doublon de classe)', async () => {
  const c = (await db.query(`select count(*)::int n from classes where sans_accents(nom_classe) = 'coran niveau 1'`)).rows[0].n
  return c === 1 && r200.inscriptions === 2
})
await ok('ré-import avec « Ines » sans accent : aucun doublon d\'Inès', async () => {
  const sans = { ...foyer, classes: [{ nom: 'CORAN NIVEAU 1' }], eleves: [{ code_famille: 'F200', prenom: 'Ines' }] }
  const r = (await as(U.admin, 'select importer_donnees($1::jsonb) as r', [JSON.stringify(sans)])).rows[0].r
  const n = (await db.query(`select count(*)::int n from students where family_id = '${r200.codes.F200}'`)).rows[0].n
  const c = (await db.query(`select count(*)::int n from classes where sans_accents(nom_classe) = 'coran niveau 1'`)).rows[0].n
  return r.eleves_crees === 0 && r.eleves_mis_a_jour === 1 && n === 2 && c === 1
})
await ok('family_balance expose le nom du responsable 2 et le code famille', async () => {
  const r = (await as(U.sec, `select resp2_nom, code_famille from family_balance where family_id = '${r200.codes.F200}'`)).rows[0]
  return r.resp2_nom === 'DIALLO' && r.code_famille === 'F200'
})
await ok('homonymes : deux foyers BENALI distincts coexistent (codes différents)', async () => {
  await as(U.admin, 'select importer_donnees($1::jsonb)', [JSON.stringify({ familles: [{ code: 'F201', nom_famille: 'BENALI / DIALLO', resp1_prenom: 'Omar', resp1_tel: '0600000003' }] })])
  return (await db.query(`select count(*)::int n from families where nom_famille = 'BENALI / DIALLO'`)).rows[0].n === 2
})
await ok('demande prof « nouvel élève » : parent avec un autre nom que l\'enfant', async () => {
  await db.query(`update classes set teacher_id = '${U.prof}' where id = '${C.c1}'`)
  await as(U.prof, `insert into pending_changes (table_cible, action, donnees_proposees) values ('student','CREATION',
    '{"class_id":"${C.c1}","nom":"TRAORE","prenom":"Fanta","famille":{"nom_famille":"TRAORE","resp1_nom":"KONE","resp1_prenom":"Mariam","resp1_lien":"MERE","resp1_tel":"0600000004"}}')`)
  const id = (await db.query(`select id from pending_changes where statut='EN_ATTENTE' and donnees_proposees->>'prenom' = 'Fanta'`)).rows[0].id
  await as(U.admin, `select * from decider_demande($1, 'APPROUVE')`, [id])
  const f = (await db.query(`select f.nom_famille, f.resp1_nom, s.nom from students s join families f on f.id = s.family_id where s.prenom = 'Fanta'`)).rows[0]
  return f.nom_famille === 'TRAORE' && f.resp1_nom === 'KONE' && f.nom === 'TRAORE'
})

console.log('\nÉlèves sans fiche famille, familles vides (migration 8)')
const demandeProf = async (prenom, famille) => {
  await as(U.prof, `insert into pending_changes (table_cible, action, donnees_proposees, commentaire_auteur) values ('student','CREATION', $1::jsonb, 'Nouvelle élève')`,
    [JSON.stringify({ class_id: C.c1, nom: 'X', prenom, ...(famille ? { famille } : {}) })])
  const id = (await db.query(`select id from pending_changes where statut='EN_ATTENTE' and donnees_proposees->>'prenom' = $1`, [prenom])).rows[0].id
  await as(U.admin, `select * from decider_demande($1, 'APPROUVE')`, [id])
  return (await db.query(`select s.*, (select count(*)::int from class_students where student_id = s.id) inscrite from students s where prenom = $1`, [prenom])).rows[0]
}
await ok('prof sans aucune info parent : élève créé SANS fiche famille, inscrit dans la classe', async () => {
  const s = await demandeProf('Zoé', null)
  return s.family_id === null && s.inscrite === 1 && s.infos_famille.includes('Nouvelle élève')
})
await ok('prof avec prénom/nom du parent mais sans téléphone : sans fiche, indications conservées', async () => {
  const s = await demandeProf('Yanis', { nom_famille: 'X', resp1_prenom: 'Leila', resp1_nom: 'HAMDI', resp1_lien: 'MERE' })
  return s.family_id === null && s.infos_famille.includes('Leila HAMDI') && s.infos_famille.includes('mère')
})
await ok('prof avec téléphone : fiche famille créée', async () => (await demandeProf('Wassim', { nom_famille: 'X', resp1_tel: '0600000099' })).family_id !== null)
await ok('élève sans famille visible par le prof dans sa liste de classe (sans contact)', async () => {
  const r = await as(U.prof, `select * from roster_classe('${C.c1}')`)
  return r.rows.some((x) => x.prenom === 'Zoé' && x.family === null)
})
await ok('stats : élèves sans famille (2) et familles sans enfant comptés', async () => {
  const s = (await as(U.admin, 'select stats_admin() as s')).rows[0].s
  return s.eleves_sans_famille === 2 && s.familles_sans_enfant >= 1
})
await refuse('suppression d\'une famille ayant des paiements', () => as(U.admin, `select supprimer_famille('${F.A}')`))
await ok('suppression d\'une famille sans enfant actif ni paiement (compte famille retiré)', async () => {
  const fid = (await db.query(`select id from families where code_famille = 'F101'`)).rows[0].id  // EPSILON : 1 élève
  await db.query(`update students set statut = 'ARCHIVE' where family_id = '${fid}'`)
  await as(U.admin, `select supprimer_famille('${fid}')`)
  return n(await db.query(`select * from families where id = '${fid}'`)) === 0
})
await refuse('suppression de famille interdite au secrétariat', async () => {
  const fid = (await db.query(`select id from families where code_famille = 'F201'`)).rows[0].id
  await as(U.sec, `select supprimer_famille('${fid}')`)
})

console.log('\nHelloAsso (migration 8)')
await db.query(`insert into paiements_en_ligne (family_id, annee_scolaire, montant_cents, checkout_intent_id) values ('${F.B}', '2026-2027', 5000, 777)`)
await ok('webhook : paiement enregistré (mode HELLOASSO, reçu généré)', async () => {
  await db.query(`select enregistrer_paiement_helloasso(777, 9001, 555001, 5000, now())`)
  const p = (await db.query(`select * from payments where helloasso_payment_id = 555001`)).rows
  const e = (await db.query(`select statut from paiements_en_ligne where checkout_intent_id = 777`)).rows[0]
  return p.length === 1 && p[0].mode_paiement === 'HELLOASSO' && /^R2026-/.test(p[0].reference_recu) && e.statut === 'PAYE'
})
await ok('webhook rejoué 3 fois : un seul paiement (idempotence)', async () => {
  for (let i = 0; i < 3; i++) await db.query(`select enregistrer_paiement_helloasso(777, 9001, 555001, 5000, now())`)
  return n(await db.query(`select * from payments where helloasso_payment_id = 555001`)) === 1
})
await refuse('montant différent de l\'intention : refusé', async () => {
  await db.query(`insert into paiements_en_ligne (family_id, annee_scolaire, montant_cents, checkout_intent_id) values ('${F.B}', '2026-2027', 5000, 778)`)
  await db.query(`select enregistrer_paiement_helloasso(778, 9002, 555002, 1, now())`)
})
await ok('solde famille B mis à jour (170 − 50 = 120)', async () => Number((await as(U.famB, 'select solde from family_balance')).rows[0].solde) === 120)
await ok('la famille voit l\'état de son paiement en ligne', async () => n(await as(U.famB, 'select * from paiements_en_ligne')) === 2)
await refuse('une famille ne peut pas déclarer elle-même un paiement HelloAsso', () =>
  as(U.famB, `select enregistrer_paiement_helloasso(778, 1, 1, 5000, now())`))
await refuse('le secrétariat ne peut pas saisir un paiement en mode HELLOASSO', () =>
  as(U.sec, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom) values ('${F.B}','2026-2027',10,'HELLOASSO','x')`))
await refuse('aucun accès client au jeton HelloAsso', () => as(U.admin, 'select * from helloasso_token'))
await ok('relances : lisibles par le secrétariat, invisibles des familles', async () => {
  await db.query(`insert into relances (family_id, canal, destinataire, message, solde_cents, statut) values ('${F.B}', 'SMS', '0622222222', 'x', 12000, 'ENVOYE')`)
  return n(await as(U.sec, 'select * from relances')) === 1 && n(await as(U.famB, 'select * from relances')) === 0
})

console.log('\nDurcissement (migration 9) — tentatives d\'attaque')
await refuse('famille : appel direct de appliquer_demande() pour contourner la modération', () =>
  as(U.famA, `select appliquer_demande(row(gen_random_uuid(), 'family', '${F.A}', 'MODIFICATION', '{"resp1_tel":"0000000000"}', null, null, '${U.famA}', 'famille', 'EN_ATTENTE', now(), null, null, null)::pending_changes)`))
await refuse('même en superutilisateur hors trigger : appliquer_demande() refuse l\'appel direct', () =>
  db.query(`select appliquer_demande(row(gen_random_uuid(), 'family', '${F.A}', 'MODIFICATION', '{}', null, null, '${U.famA}', 'famille', 'EN_ATTENTE', now(), null, null, null)::pending_changes)`))
await refuse('famille : appel de recalculer_cotisation()', () => as(U.famA, `select recalculer_cotisation('${F.B}')`))
await refuse('anonyme : aucune fonction exécutable (whoami)', async () => {
  await db.exec(`set role anon`)
  try { await db.query('select whoami()') } finally { await db.exec('reset role') }
})
await ok('notes internes : invisibles de la famille, lisibles par le secrétariat', async () => {
  await db.query(`insert into family_private values ('${F.A}', 'Situation sensible')`)
  return n(await as(U.famA, 'select * from family_private')) === 0 && n(await as(U.sec, 'select * from family_private')) === 1
})
await ok('saisi_par forcé : un prof ne peut pas attribuer sa saisie à un autre', async () => {
  await db.query(`update classes set teacher_id = '${U.prof}' where id = '${C.c2}'`)
  await as(U.prof, `insert into grades (student_id, class_id, matiere, note, saisi_par) values ('${S.a1}', '${C.c2}', 'Lecture', 12, '${U.prof2}')`)
  return (await db.query(`select saisi_par from grades where note = 12 and matiere = 'Lecture' order by created_at desc limit 1`)).rows[0].saisi_par === U.prof
})
await refuse('paiement daté dans le futur', () =>
  as(U.sec, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom, date_paiement) values ('${F.B}','2026-2027',10,'ESPECES','x', now() + interval '10 days')`))
await refuse('paiement aberrant (> 10 000 €)', () =>
  as(U.sec, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom) values ('${F.B}','2026-2027',50000,'ESPECES','x')`))
await refuse('demande surdimensionnée (> 20 ko)', () =>
  as(U.famA, `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('family','MODIFICATION','${F.A}', jsonb_build_object('adresse_postale', repeat('x', 30000)))`))
await refuse('famille B : lecture des présences de la famille A (accès direct par id)', async () => {
  const r = await as(U.famB, `select * from attendance where student_id = '${S.a1}'`)
  if (r.rows.length === 0) throw new Error('0 ligne visible')
})
await refuse('famille B : modification d\'une note de la famille A', async () => {
  const r = await as(U.famB, `update grades set note = 20 where student_id = '${S.a1}'`)
  if (r.affectedRows === 0) throw new Error('0 ligne modifiée')
})

console.log('\nProfs, échéances HelloAsso, notifications (migration 10)')
await refuse('prof : fiche d\'une famille sans aucun élève inscrit', async () => {
  await db.query(`insert into families (id, nom_famille, resp1_nom, resp1_prenom, resp1_lien, resp1_tel) values ('10000000-0000-0000-0000-0000000000cc', 'CACHEE', 'CACHEE', 'Cy', 'PERE', '0600000000')`)
  if ((await as(U.prof2, `select * from families where id = '10000000-0000-0000-0000-0000000000cc'`)).rows.length === 0) throw new Error('0 ligne')
})
await ok('prof : jamais les notes internes', async () => n(await as(U.prof, 'select * from family_private')) === 0)
await refuse('échéancier incohérent (somme ≠ total) refusé par la base', () => db.query(
  `insert into paiements_en_ligne (family_id, annee_scolaire, montant_cents, checkout_intent_id, nb_echeances, echeances)
   values ('${F.B}', '2026-2027', 5000, 900, 3, '[{"date":"2026-10-07","montant_cents":1667},{"date":"2026-11-07","montant_cents":1667},{"date":"2026-12-07","montant_cents":1667}]')`))
await db.query(`insert into paiements_en_ligne (family_id, annee_scolaire, montant_cents, checkout_intent_id, nb_echeances, echeances)
  values ('${F.B}', '2026-2027', 5000, 901, 3, '[{"date":"2026-10-07","montant_cents":1668},{"date":"2026-11-07","montant_cents":1666},{"date":"2026-12-07","montant_cents":1666}]')`)
await ok('3 échéances (16,68 + 16,66 + 16,66 = 50,00) : EN_COURS puis PAYE', async () => {
  await db.query(`select enregistrer_paiement_helloasso(901, 7001, 660001, 1668, now())`)
  const s1 = (await db.query(`select statut from paiements_en_ligne where checkout_intent_id = 901`)).rows[0].statut
  await db.query(`select enregistrer_paiement_helloasso(901, 7001, 660002, 1666, now())`)
  await db.query(`select enregistrer_paiement_helloasso(901, 7001, 660003, 1666, now())`)
  const s3 = (await db.query(`select statut from paiements_en_ligne where checkout_intent_id = 901`)).rows[0].statut
  const p = (await db.query(`select commentaire from payments where paiement_en_ligne_id is not null and helloasso_payment_id between 660001 and 660003 order by helloasso_payment_id`)).rows
  return s1 === 'EN_COURS' && s3 === 'PAYE' && p.length === 3 && p[2].commentaire.startsWith('Échéance 3/3')
})
await refuse('4e prélèvement au-delà du total prévu', () => db.query(`select enregistrer_paiement_helloasso(901, 7001, 660004, 1666, now())`))
await refuse('montant hors échéancier', () => db.query(`select enregistrer_paiement_helloasso(901, 7001, 660005, 999, now())`))
await ok('paiement reçu → notification « Paiement reçu » pour la famille B', async () =>
  n(await as(U.famB, `select * from notifications where titre = 'Paiement reçu'`)) >= 3)
await ok('absence non justifiée du jour → notification à la famille', async () => {
  await as(U.prof, `insert into attendance (student_id, class_id, date_seance, statut) values ('${S.a1}', '${C.c2}', current_date, 'ABSENT_NON_JUSTIFIE')
    on conflict (student_id, class_id, date_seance, creneau) do update set statut = excluded.statut`)
  const r = await as(U.famA, `select * from notifications where titre like 'Absence de%'`)
  return r.rows.length === 1 && r.rows[0].corps.includes('Amine')
})
await ok('absence ancienne (rattrapage d\'appel) : pas de notification', async () => {
  const avant = n(await db.query(`select * from notifications where titre like 'Absence%'`))
  await as(U.prof, `insert into attendance (student_id, class_id, date_seance, statut) values ('${S.a1}', '${C.c2}', current_date - 10, 'ABSENT_NON_JUSTIFIE')`)
  return n(await db.query(`select * from notifications where titre like 'Absence%'`)) === avant
})
await ok('notifications : chaque famille ne voit que les siennes', async () =>
  n(await as(U.famB, `select * from notifications where titre like 'Absence%'`)) === 0)
await ok('appareils : enregistrement de son propre jeton', async () =>
  n(await as(U.famA, `insert into appareils (profile_id, token) values ('${U.famA}', 'jeton-A') returning *`)) === 1)
await refuse('appareils : impossible d\'enregistrer un jeton au nom d\'un autre', () =>
  as(U.famA, `insert into appareils (profile_id, token) values ('${U.famB}', 'jeton-pirate')`))
await ok('appareils : invisibles des autres utilisateurs', async () => n(await as(U.famB, 'select * from appareils')) === 0)
await ok('téléphone partagé : le jeton passe au dernier compte connecté', async () => {
  await as(U.famB, `select enregistrer_appareil('jeton-A-partage-0123456789', 'android')`)
  await as(U.famA, `select enregistrer_appareil('jeton-A-partage-0123456789', 'android')`)
  const r = (await db.query(`select profile_id from appareils where token = 'jeton-A-partage-0123456789'`)).rows
  return r.length === 1 && r[0].profile_id === U.famA
})

console.log('\nImport des paiements (migration 12)')
const avecPaiements = { familles: [], classes: [], eleves: [], paiements: [
  { code_famille: 'F100', date: '2026-09-15', montant: '100', mode: 'CHEQUE', reference: '1234567', encaisse_par: 'Samia' },
  { code_famille: 'F100', date: '2026-09-20', montant: '50.5', mode: 'ESPECES' },
  { code_famille: 'F999', date: '2026-09-20', montant: '10', mode: 'ESPECES' },
] }
let rp
await ok('2 paiements importés, 1 code inconnu signalé, reçus générés', async () => {
  rp = (await as(U.admin, 'select importer_donnees($1::jsonb) as r', [JSON.stringify(avecPaiements)])).rows[0].r
  const p = (await db.query(`select reference_recu, montant, numero_cheque, encaisse_par_nom from payments where family_id = '${imp.codes.F100}' order by date_paiement`)).rows
  return rp.paiements === 2 && rp.avertissements.some((a) => a.includes('F999')) && p.length === 2 && /^R2026-/.test(p[0].reference_recu)
    && p[0].numero_cheque === '1234567' && p[0].encaisse_par_nom === 'Samia' && Number(p[1].montant) === 50.5
})
await ok('aucune notification « Paiement reçu » pour un import', async () => {
  const fam = (await db.query(`select id from profiles where family_id = '${imp.codes.F100}'`)).rows
  return fam.length === 0 || n(await db.query(`select * from notifications where titre = 'Paiement reçu' and profile_id = any($1)`, [fam.map((x) => x.id)])) === 0
})
await ok('ré-import identique : aucun doublon de paiement', async () => {
  const r = (await as(U.admin, 'select importer_donnees($1::jsonb) as r', [JSON.stringify(avecPaiements)])).rows[0].r
  return r.paiements === 0 && r.paiements_deja_presents === 2
})
await ok('solde DELTA mis à jour (340 − 150,50 = 189,50)', async () =>
  Number((await db.query(`select solde from family_balance where family_id = '${imp.codes.F100}'`)).rows[0].solde) === 189.5)
await refuse('mode HELLOASSO interdit à l\'import', () => as(U.admin, 'select importer_donnees($1::jsonb)',
  [JSON.stringify({ paiements: [{ code_famille: 'F100', date: '2026-09-21', montant: '5', mode: 'HELLOASSO' }] })]))

console.log('\nVie scolaire : direction, appel par demi-journée, écarts (migration 13)')
const P = { p4: '00000000-0000-0000-0000-0000000000d4', p5: '00000000-0000-0000-0000-0000000000d5', p6: '00000000-0000-0000-0000-0000000000d6' }
await db.exec(`
  insert into auth.users (id) values ('${P.p4}'), ('${P.p5}'), ('${P.p6}');
  insert into profiles (id, role, nom, prenom) values ('${P.p4}', 'professeur', 'QUATRE', 'Prof'), ('${P.p5}', 'professeur', 'CINQ', 'Prof'), ('${P.p6}', 'professeur', 'SIX', 'Prof');
`)
await refuse('un professeur ne se nomme pas directeur', () => as(U.prof, `select definir_direction('${U.prof}', 'DIRECTEUR')`))
await ok('l\'administrateur nomme le directeur', async () => {
  await as(U.admin, `select definir_direction('${U.prof}', 'DIRECTEUR')`)
  return (await as(U.prof, 'select whoami() as w')).rows[0].w.direction === 'DIRECTEUR'
})
await ok('le directeur donne ses droits à 2 professeurs (et les garde)', async () => {
  await as(U.prof, `select definir_direction('${U.prof2}', 'ADJOINT')`)
  await as(U.prof, `select definir_direction('${P.p4}', 'ADJOINT')`)
  return n(await db.query(`select * from profiles where direction is not null`)) === 3
})
await refuse('pas de 3e adjoint', () => as(U.prof, `select definir_direction('${P.p5}', 'ADJOINT')`))
await refuse('le directeur ne nomme pas un autre directeur', () => as(U.prof, `select definir_direction('${P.p5}', 'DIRECTEUR')`))
await refuse('un adjoint ne nomme personne', () => as(U.prof2, `select definir_direction('${P.p5}', 'ADJOINT')`))
await ok('le directeur retire les droits d\'un adjoint', async () => {
  await as(U.prof, `select definir_direction('${P.p4}', null)`)
  return (await db.query(`select direction from profiles where id = '${P.p4}'`)).rows[0].direction === null
})
await ok('la direction voit l\'équipe des professeurs', async () => n(await as(U.prof2, 'select * from professeurs_equipe()')) >= 5)
await ok('un professeur sans droits ne voit pas la liste', async () => n(await as(P.p5, 'select * from professeurs_equipe()')) === 0)

await ok('famille sans aucun numéro acceptée et comptée dans les alertes', async () => {
  await db.query(`insert into families (id, nom_famille, resp1_nom, resp1_prenom, resp1_lien) values ('10000000-0000-0000-0000-0000000000dd', 'SANSNUM', 'SANSNUM', 'Sami', 'PERE')`)
  await db.query(`insert into students (id, family_id, nom, prenom) values ('20000000-0000-0000-0000-0000000000dd', '10000000-0000-0000-0000-0000000000dd', 'SANSNUM', 'Sofia')`)
  await db.query(`insert into class_students values ('${C.c1}', '20000000-0000-0000-0000-0000000000dd')`)
  return (await as(U.admin, 'select stats_admin() as s')).rows[0].s.familles_sans_telephone >= 1
})

const appel = (uid, classe, recs, creneau = 'MATIN') =>
  as(uid, `select enregistrer_appel('${classe}', current_date, '${creneau}', $1::jsonb) as r`, [JSON.stringify(recs)]).then((x) => x.rows[0].r)
const presence = async (s, classe) => (await db.query(
  `select statut, parti_a, saisi_par from attendance where student_id = '${s}' and class_id = '${classe}' and date_seance = current_date and creneau = 'APRES_MIDI'`)).rows[0]
await ok('1er appel (après-midi) par un professeur', async () => {
  const r = await appel(P.p5, C.c2, [{ student_id: S.a2, statut: 'ABSENT_NON_JUSTIFIE' }, { student_id: S.b1, statut: 'PRESENT' }], 'APRES_MIDI')
  return r.ecarts === 0 && (await presence(S.b1, C.c2)).saisi_par === P.p5
})
await ok('2e professeur : absent → arrivé en retard (écart expliqué, statut RETARD)', async () => {
  const r = await appel(P.p6, C.c2, [{ student_id: S.a2, statut: 'PRESENT', motif: 'RETARD' }], 'APRES_MIDI')
  return r.ecarts === 1 && r.non_expliques === 0 && (await presence(S.a2, C.c2)).statut === 'RETARD'
})
await ok('2e professeur : présent → parti avec un parent (reste présent, heure de départ)', async () => {
  const r = await appel(P.p6, C.c2, [{ student_id: S.b1, statut: 'ABSENT_NON_JUSTIFIE', motif: 'PARTI_AVEC_PARENT' }], 'APRES_MIDI')
  const p = await presence(S.b1, C.c2)
  return r.ecarts === 1 && p.statut === 'PRESENT' && p.parti_a !== null
})
await ok('3e professeur : élève parti noté absent → aucun nouvel écart', async () =>
  (await appel(P.p5, C.c2, [{ student_id: S.b1, statut: 'ABSENT_NON_JUSTIFIE' }], 'APRES_MIDI')).ecarts === 0)
await ok('appel unique : un professeur suivant ne « confirme » plus (aucun passage ajouté)', async () => {
  await appel(P.p4, C.c2, [], 'APRES_MIDI')
  return n(await as(P.p4, `select * from appels_seance('${C.c2}', current_date, 'APRES_MIDI')`)) === 4
})
await refuse('appel unique : un professeur suivant ne refait pas l\'appel (présent → absent sans motif)', () =>
  appel(P.p4, C.c2, [{ student_id: S.a2, statut: 'ABSENT_NON_JUSTIFIE' }], 'APRES_MIDI'))
await ok('écart SANS explication : à traiter + alerte au directeur et à l\'adjoint', async () => {
  const avant = n(await db.query(`select * from notifications where titre like '⚠ Appel%'`))
  const r = await appel(P.p5, C.c2, [{ student_id: S.a2, statut: 'ABSENT_NON_JUSTIFIE' }], 'APRES_MIDI')
  const alertes = (await db.query(`select profile_id from notifications where titre like '⚠ Appel%'`)).rows.slice(avant).map((x) => x.profile_id)
  return r.non_expliques === 1 && alertes.includes(U.prof) && alertes.includes(U.prof2) && alertes.length === 2
})
await ok('le même professeur qui corrige son propre appel : pas d\'écart', async () =>
  (await appel(P.p5, C.c2, [{ student_id: S.a2, statut: 'PRESENT' }], 'APRES_MIDI')).ecarts === 0)
await refuse('motif « retard » incohérent (était présent) : non retenu → écart à traiter', async () => {
  const r = await appel(P.p6, C.c2, [{ student_id: S.a2, statut: 'ABSENT_NON_JUSTIFIE', motif: 'RETARD' }], 'APRES_MIDI')
  if (r.non_expliques === 1) throw new Error('motif incohérent ignoré')
})
await refuse('créneau inconnu', () => appel(P.p5, C.c2, [], 'SOIR'))
await refuse('élève hors de la classe', () => appel(P.p5, C.c1, [{ student_id: S.b1, statut: 'PRESENT' }]))
await refuse('séance future', () => as(P.p5, `select enregistrer_appel('${C.c2}', current_date + 1, 'MATIN', '[]'::jsonb)`))
await refuse('une famille ne fait pas l\'appel', () => appel(U.famA, C.c2, []))
await refuse('motif AUTRE réservé à la direction', () => appel(P.p5, C.c2, [{ student_id: S.b1, statut: 'PRESENT', motif: 'AUTRE' }], 'APRES_MIDI'))

let ecartId
await ok('la direction voit les écarts à traiter, pas un simple professeur', async () => {
  const r = await as(U.prof2, `select * from liste_ecarts('A_TRAITER')`)
  ecartId = r.rows[0]?.id
  return r.rows.length === 1 && r.rows[0].classe === 'Coran 3' && n(await as(P.p5, `select * from liste_ecarts('A_TRAITER')`)) === 0
})
await refuse('un professeur sans droits ne traite pas un écart', () => as(P.p5, `select traiter_ecart('${ecartId}', 'ERREUR')`))
await refuse('motif « Autre » sans précision', () => as(U.prof2, `select traiter_ecart('${ecartId}', 'AUTRE', '  ')`))
await ok('l\'adjoint traite l\'écart (erreur d\'appel)', async () => {
  await as(U.prof2, `select traiter_ecart('${ecartId}', 'ERREUR', 'Vérifié avec la famille')`)
  return (await db.query(`select etat, traite_par from ecarts_presence where id = '${ecartId}'`)).rows[0].traite_par === U.prof2
})

console.log('\nDemandes des professeurs validées par la direction (migration 13)')
const demande = async (uid, table, action, record, data) => (await as(uid,
  `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ($1, $2, $3, $4::jsonb) returning id`,
  [table, action, record, JSON.stringify(data)])).rows[0].id
let dTel, dClasse, dFam
await ok('un prof propose le numéro de la maman d\'une famille sans numéro', async () => {
  dTel = await demande(P.p5, 'family', 'MODIFICATION', '10000000-0000-0000-0000-0000000000dd', { resp2_prenom: 'Sara', resp2_lien: 'MERE', resp2_tel: '0712345678' })
  return n(await db.query(`select * from notifications where titre = 'Demande à valider' and profile_id = '${U.prof}'`)) >= 1
})
await refuse('un prof sans droits ne valide pas', () => as(P.p6, `select decider_demande('${dTel}', 'APPROUVE')`))
await ok('l\'adjoint valide : numéro enregistré, famille plus « sans téléphone »', async () => {
  await as(U.prof2, `select decider_demande('${dTel}', 'APPROUVE')`)
  const f = (await db.query(`select resp2_tel, sans_telephone(families) as st from families where id = '10000000-0000-0000-0000-0000000000dd'`)).rows[0]
  return f.resp2_tel === '0712345678' && f.st === false
})
await ok('la liste « 1A » est en fait la « Coran 3 » : demande de renommage', async () => {
  dClasse = await demande(P.p5, 'class', 'MODIFICATION', C.c1, { nom_classe: 'Coran 3' })
  return (await db.query(`select donnees_avant from pending_changes where id = '${dClasse}'`)).rows[0].donnees_avant.nom_classe === 'Débutant 1'
})
await ok('validée par le directeur : les deux noms sont échangés, listes et appels conservés', async () => {
  await as(U.prof, `select decider_demande('${dClasse}', 'APPROUVE')`)
  const r = Object.fromEntries((await db.query(`select id, nom_classe from classes where id in ('${C.c1}', '${C.c2}')`)).rows.map((x) => [x.id, x.nom_classe]))
  return r[C.c1] === 'Coran 3' && r[C.c2] === 'Débutant 1'
})
await ok('élève sans fiche famille : le prof obtient les numéros → fiche créée et rattachée', async () => {
  await db.query(`insert into students (id, family_id, nom, prenom) values ('20000000-0000-0000-0000-0000000000ee', null, 'ORPHELIN', 'Omar')`)
  await db.query(`insert into class_students values ('${C.c2}', '20000000-0000-0000-0000-0000000000ee')`)
  dFam = await demande(P.p6, 'student', 'MODIFICATION', '20000000-0000-0000-0000-0000000000ee',
    { famille: { resp1_prenom: 'Karim', resp1_lien: 'PERE', resp1_tel: '0611223344', resp2_prenom: 'Lina', resp2_lien: 'MERE', resp2_tel: '' } })
  await as(U.prof, `select decider_demande('${dFam}', 'APPROUVE')`)
  const s = (await db.query(`select s.family_id, f.resp1_tel, f.nom_famille from students s join families f on f.id = s.family_id where s.id = '20000000-0000-0000-0000-0000000000ee'`)).rows[0]
  return s?.resp1_tel === '0611223344' && s.nom_famille === 'ORPHELIN'
})
await refuse('la direction ne valide pas une demande de famille (réservé à l\'admin)', async () => {
  const id = await demande(U.famB, 'family', 'MODIFICATION', F.B, { resp1_tel: '0699000000' })
  await as(U.prof, `select decider_demande('${id}', 'APPROUVE')`)
})
await refuse('la direction ne change pas la nature d\'une demande', async () => {
  const id = await demande(P.p5, 'class_student', 'SUPPRESSION', S.a2, { class_id: C.c2 })
  const r = await as(U.prof, `update pending_changes set action = 'TRANSFERT_CLASSE' where id = '${id}'`)
  if (r.affectedRows === 0) throw new Error('0 ligne')
})
await ok('un simple prof ne voit pas les demandes des autres ; la direction oui', async () =>
  n(await as(P.p6, `select * from pending_changes where auteur_id = '${P.p5}'`)) === 0
  && n(await as(U.prof2, `select * from pending_changes where auteur_id = '${P.p5}'`)) >= 3)

console.log('\nValidation par le secrétariat (migration 14)')
let dSec
await ok('le secrétariat voit les demandes des professeurs, pas celles des familles', async () => {
  dSec = await demande(P.p5, 'family', 'MODIFICATION', F.A, { resp2_tel: '0755555555' })
  const r = await as(U.sec, `select role_auteur from pending_changes where statut = 'EN_ATTENTE'`)
  return r.rows.some((x) => x.role_auteur === 'professeur') && r.rows.every((x) => x.role_auteur === 'professeur')
})
await ok('le directeur est notifié de chaque demande', async () =>
  n(await db.query(`select * from notifications where titre = 'Demande à valider' and profile_id = '${U.prof}' and corps like '%numéros%'`)) >= 2)
await ok('le secrétariat valide la demande d\'un professeur', async () => {
  await as(U.sec, `select decider_demande('${dSec}', 'APPROUVE')`)
  return (await db.query(`select resp2_tel from families where id = '${F.A}'`)).rows[0].resp2_tel === '0755555555'
})
await refuse('le secrétariat ne valide toujours pas une demande de famille', async () => {
  const id = await demande(U.famA, 'family', 'MODIFICATION', F.A, { adresse_postale: 'y' })
  await as(U.sec, `select decider_demande('${id}', 'APPROUVE')`)
})

await ok('import : élève sans code famille créé sans fiche famille, sans doublon au ré-import', async () => {
  const sans = { classes: [{ nom: 'Coran 3' }], eleves: [{ code_famille: '', nom: 'Arous', prenom: 'Zakaria', classe: 'Coran 3' }] }
  const r1 = (await as(U.admin, 'select importer_donnees($1::jsonb) as r', [JSON.stringify(sans)])).rows[0].r
  const r2 = (await as(U.admin, 'select importer_donnees($1::jsonb) as r', [JSON.stringify(sans)])).rows[0].r
  const n = (await db.query(`select count(*)::int n from students where family_id is null and nom = 'AROUS' and prenom = 'Zakaria'`)).rows[0].n
  return r1.eleves_crees === 1 && r2.eleves_mis_a_jour === 1 && n === 1
})

console.log('\nFiche élève corrigée par le professeur (migration 15)')
let dFiche
await ok('le prof corrige l\'orthographe et ajoute le papa : l\'avant contient les responsables', async () => {
  dFiche = await demande(U.prof2, 'student', 'MODIFICATION', S.b1,
    { prenom: 'Bilel', nom: 'Betta', famille: { resp2_prenom: 'Youssef', resp2_nom: 'beta', resp2_lien: 'PERE' } })
  const av = (await db.query(`select donnees_avant from pending_changes where id = '${dFiche}'`)).rows[0].donnees_avant
  return av.eleve === 'Bilal BETA' && av.famille.resp1_prenom === 'Bea' && av.famille.resp2_prenom === null
})
await ok('validée par le secrétariat : élève renommé, papa ajouté, maman inchangée', async () => {
  await as(U.sec, `select decider_demande('${dFiche}', 'APPROUVE')`)
  const s = (await db.query(`select s.prenom, s.nom, f.resp1_prenom, f.resp1_tel, f.resp2_prenom, f.resp2_nom, f.resp2_lien
    from students s join families f on f.id = s.family_id where s.id = '${S.b1}'`)).rows[0]
  return s.prenom === 'Bilel' && s.nom === 'BETTA' && s.resp1_prenom === 'Bea' && s.resp1_tel === '0622222222'
    && s.resp2_prenom === 'Youssef' && s.resp2_nom === 'BETA' && s.resp2_lien === 'PERE'
})
await refuse('un prénom vide est refusé à la validation', async () => {
  const id = await demande(U.prof2, 'student', 'MODIFICATION', S.b1, { prenom: ' ' })
  await as(U.sec, `select decider_demande('${id}', 'APPROUVE')`)
})
await refuse('une famille ne corrige pas directement la fiche de son enfant', () =>
  as(U.famA, `update students set prenom = 'X' where id = '${S.a1}' returning id`).then((r) => { if (!r.rows.length) throw new Error('aucune ligne') }))

console.log('\nLien avec l\'enfant précisé pour chaque responsable (migration 16)')
await ok('la famille précise que le responsable 1 est la mère : appliqué après validation admin', async () => {
  const id = await demande(U.famA, 'family', 'MODIFICATION', F.A, { resp1_lien: 'MERE', resp2_lien: 'PERE' })
  await as(U.admin, `select decider_demande('${id}', 'APPROUVE')`)
  const f = (await db.query(`select resp1_lien, resp1_prenom, resp2_lien from families where id = '${F.A}'`)).rows[0]
  return f.resp1_lien === 'MERE' && f.resp2_lien === 'PERE' && f.resp1_prenom === 'Ali'
})
await ok('un prof propose le numéro du tuteur (responsable 1) : lien et prénom mis à jour', async () => {
  const id = await demande(U.prof2, 'family', 'MODIFICATION', F.B, { resp1_lien: 'TUTEUR', resp1_prenom: 'Hamid', resp1_tel: '0633333333' })
  await as(U.sec, `select decider_demande('${id}', 'APPROUVE')`)
  const f = (await db.query(`select resp1_lien, resp1_prenom, resp1_tel, resp1_nom from families where id = '${F.B}'`)).rows[0]
  return f.resp1_lien === 'TUTEUR' && f.resp1_prenom === 'Hamid' && f.resp1_tel === '0633333333' && f.resp1_nom === 'BETA'
})

console.log('\nAjout / déplacement d\'élève depuis l\'appel (migration 17)')
const classesDe = async (s) => (await db.query(`select c.id from class_students cs join classes c on c.id = cs.class_id where cs.student_id = '${s}'`)).rows.map((r) => r.id)
await ok('recherche dans toute l\'école, sans accents, mots dans le désordre', async () => {
  const r = (await as(P.p6, `select * from rechercher_eleves('alpha AMINE', '2026-2027')`)).rows
  return r.length === 1 && r[0].id === S.a1 && r[0].classes
})
await refuse('une famille ne recherche pas les élèves de l\'école', async () => {
  if ((await as(U.famA, `select * from rechercher_eleves('alpha', '2026-2027')`)).rows.length === 0) throw new Error('vide')
})
await ok('un élève d\'une autre classe est déplacé ; direction et secrétariat prévenus avec le détail', async () => {
  await db.exec(`delete from class_students where student_id = '${S.b1}'; insert into class_students values ('${C.c2}', '${S.b1}')`)
  const r = (await as(P.p6, `select inscrire_eleve_appel('${C.c1}', '${S.b1}') as r`)).rows[0].r
  const notifs = (await db.query(`select profile_id, corps from notifications where titre = 'Élève déplacé'`)).rows
  const cls = await classesDe(S.b1)
  return r.action === 'DEPLACE' && cls.length === 1 && cls[0] === C.c1
    && notifs.some((n) => n.profile_id === U.prof) && notifs.some((n) => n.profile_id === U.sec) && notifs[0].corps.includes('vers')
})
await ok('un élève inexistant est créé sans fiche famille et inscrit ; notification « ajouté »', async () => {
  const r = (await as(P.p6, `select inscrire_eleve_appel('${C.c1}', null, $1::jsonb) as r`,
    [JSON.stringify({ prenom: 'Ilyes', nom: 'Nouveau', date_naissance: '2017-03-02', genre: 'M' })])).rows[0].r
  const s = (await db.query(`select nom, genre, family_id, infos_famille from students where id = '${r.student_id}'`)).rows[0]
  return r.action === 'AJOUTE' && s.nom === 'NOUVEAU' && s.genre === 'M' && s.family_id === null && s.infos_famille.includes('appel')
    && n(await db.query(`select * from notifications where titre = 'Nouvel élève ajouté' and profile_id = '${U.sec}'`)) === 1
})
await ok('même prénom et même nom : l\'élève existant est repris, pas de doublon', async () => {
  const r = (await as(P.p6, `select inscrire_eleve_appel('${C.c2}', null, $1::jsonb) as r`, [JSON.stringify({ prenom: 'ilyès', nom: 'nouveau' })])).rows[0].r
  return r.action === 'DEPLACE' && n(await db.query(`select * from students where nom = 'NOUVEAU'`)) === 1
})
await refuse('une famille n\'inscrit pas d\'élève', () => as(U.famA, `select inscrire_eleve_appel('${C.c1}', '${S.a1}')`))
await ok('la liste de classe renvoie la date de naissance et le genre', async () => {
  const r = (await as(U.sec, `select * from roster_classe('${C.c1}')`)).rows.find((x) => x.id === S.b1)
  return r && 'genre' in r && 'date_naissance' in r && r.date_naissance !== undefined
})

console.log('\nFiche des enfants vérifiée par les parents (migration 18)')
await ok('la famille corrige le prénom et la date de naissance de son enfant : appliqué après validation admin', async () => {
  const id = await demande(U.famA, 'student', 'MODIFICATION', S.a2, { prenom: 'Yasmina', date_naissance: '2016-05-04' })
  await as(U.admin, `select decider_demande('${id}', 'APPROUVE')`)
  const s = (await db.query(`select prenom, date_naissance::text d from students where id = '${S.a2}'`)).rows[0]
  return s.prenom === 'Yasmina' && s.d === '2016-05-04'
})
await refuse('une famille ne corrige pas l\'enfant d\'une autre famille', () =>
  demande(U.famA, 'student', 'MODIFICATION', S.b1, { prenom: 'X' }))
await refuse('une famille ne change pas le rattachement de son enfant', () =>
  demande(U.famA, 'student', 'MODIFICATION', S.a1, { family_id: F.B }))
await refuse('une famille ne passe pas les responsables par la fiche élève', () =>
  demande(U.famA, 'student', 'MODIFICATION', S.a1, { famille: { resp1_tel: '0600000000' } }))
await refuse('le secrétariat ne valide pas une demande de famille', async () => {
  const id = await demande(U.famA, 'student', 'MODIFICATION', S.a1, { nom: 'ALFA' })
  await as(U.sec, `select decider_demande('${id}', 'APPROUVE')`)
})
await ok('les parents indiquent une allergie : enregistrée tout de suite, direction et secrétariat prévenus', async () => {
  await as(U.famA, `select maj_infos_importantes('${S.a1}', '  Allergie aux arachides  ')`)
  const s = (await db.query(`select infos_importantes from students where id = '${S.a1}'`)).rows[0]
  const notifs = (await db.query(`select profile_id, corps from notifications where titre like 'Informations importantes%'`)).rows
  return s.infos_importantes === 'Allergie aux arachides' && notifs.some((x) => x.profile_id === U.sec)
    && notifs.some((x) => x.profile_id === U.prof) && notifs[0].corps.includes('arachides')
})
await refuse('une famille ne renseigne pas l\'enfant d\'une autre famille', () =>
  as(U.famA, `select maj_infos_importantes('${S.b1}', 'x')`))
await ok('un professeur complète l\'information ; la liste de classe l\'affiche', async () => {
  await as(U.prof2, `select maj_infos_importantes('${S.b1}', 'Asthme : ventoline dans le cartable')`)
  const r = (await as(U.sec, `select * from roster_classe('${C.c2}')`)).rows.concat((await as(U.sec, `select * from roster_classe('${C.c1}')`)).rows)
  return r.find((x) => x.id === S.b1)?.infos_importantes?.startsWith('Asthme')
})
await ok('le secrétariat efface l\'information (texte vide)', async () => {
  await as(U.sec, `select maj_infos_importantes('${S.b1}', '   ')`)
  return (await db.query(`select infos_importantes from students where id = '${S.b1}'`)).rows[0].infos_importantes === null
})
await refuse('plus de 500 caractères sont refusés', () => as(U.famA, `select maj_infos_importantes('${S.a1}', repeat('a', 501))`))
await refuse('appel anonyme refusé', () => as(null, `select maj_infos_importantes('${S.a1}', 'x')`))

console.log('\nVirements mensuels à valider (migration 19)')
let vir
await ok('le secrétariat note un virement mensuel de 55 € le 5 du mois', async () => {
  vir = (await as(U.sec, `insert into virements_permanents (family_id, montant, jour, date_debut, titulaire)
    values ('${F.A}', 55, 5, current_date - 75, ' M. ALPHA ') returning id, titulaire, cree_par`)).rows[0]
  return vir.titulaire === 'M. ALPHA' && vir.cree_par === U.sec
})
await refuse('une famille ne crée pas de virement', () =>
  as(U.famA, `insert into virements_permanents (family_id, montant, jour) values ('${F.A}', 10, 1)`))
let attendus
await ok('les virements attendus (un par mois jusqu\'à aujourd\'hui) sont à valider', async () => {
  attendus = (await as(U.sec, `select * from virements_a_valider() where virement_id = '${vir.id}'`)).rows
  const today = new Date().toISOString().slice(0, 10)
  return attendus.length >= 2 && attendus.every((a) => a.echeance.toISOString().slice(0, 10) <= today && a.statut === null)
})
await ok('jour 31 : le virement d\'un mois de 30 jours est attendu le 30', async () => {
  const r = (await db.query(`select e::text from echeances_virement(row(gen_random_uuid(), '${F.A}', 10, 31, '2026-04-01', null, null, null, true, null, now())::virements_permanents, '2026-05-02') e`)).rows
  return r.length === 1 && r[0].e === '2026-04-30'
})
await ok('« reçu » : le paiement est enregistré (virement, reçu, notification à la famille)', async () => {
  const e = attendus[0].echeance.toISOString().slice(0, 10)
  const r = (await as(U.sec, `select valider_virement('${vir.id}', '${e}', true) as r`)).rows[0].r
  const p = (await db.query(`select montant, mode_paiement, reference_recu, commentaire from payments where id = '${r.payment_id}'`)).rows[0]
  const reste = (await as(U.sec, `select * from virements_a_valider() where virement_id = '${vir.id}'`)).rows
  return Number(p.montant) === 55 && p.mode_paiement === 'VIREMENT' && p.reference_recu === r.reference && p.commentaire.includes('Virement mensuel')
    && reste.length === attendus.length - 1
    && n(await db.query(`select * from notifications where titre = 'Paiement reçu' and corps like '%${r.reference}%'`)) >= 1
})
await refuse('un virement déjà enregistré ne l\'est pas deux fois', () =>
  as(U.sec, `select valider_virement('${vir.id}', '${attendus[0].echeance.toISOString().slice(0, 10)}', true)`))
await ok('« non reçu » : noté, reste dans la liste comme non reçu, puis « finalement reçu » avec un autre montant', async () => {
  const e = attendus[1].echeance.toISOString().slice(0, 10)
  await as(U.sec, `select valider_virement('${vir.id}', '${e}', false)`)
  const nr = (await as(U.sec, `select statut from virements_a_valider() where virement_id = '${vir.id}' and echeance = '${e}'`)).rows[0]
  const r = (await as(U.admin, `select valider_virement('${vir.id}', '${e}', true, 50, '${e}') as r`)).rows[0].r
  const rec = (await db.query(`select statut, montant from virements_recus where virement_id = '${vir.id}' and echeance = '${e}'`)).rows[0]
  return nr.statut === 'NON_RECU' && r.reference && rec.statut === 'RECU' && Number(rec.montant) === 50
})
await refuse('une date qui n\'est pas une échéance est refusée', () => as(U.sec, `select valider_virement('${vir.id}', current_date + 40, true)`))
await refuse('une famille ne valide pas un virement', () =>
  as(U.famA, `select valider_virement('${vir.id}', '${attendus.at(-1).echeance.toISOString().slice(0, 10)}', true)`))
await ok('la famille voit son virement mensuel, pas celui des autres', async () =>
  n(await as(U.famA, `select * from virements_permanents`)) === 1 && n(await as(U.famB, `select * from virements_permanents`)) === 0)
await ok('une famille ne voit rien à valider', async () => n(await as(U.famA, `select * from virements_a_valider()`)) === 0)

console.log('\nVirements : jamais de paiement en double (migration 32)')
let virB, echB
await ok('un virement déjà saisi à la main (même mois, même montant) n\'est plus proposé à la validation', async () => {
  virB = (await as(U.sec, `insert into virements_permanents (family_id, montant, jour, date_debut) values ('${F.B}', 40, 3, current_date - 75) returning id`)).rows[0]
  const av = (await as(U.sec, `select * from virements_a_valider() where virement_id = '${virB.id}'`)).rows
  echB = av.map((a) => a.echeance.toISOString().slice(0, 10))
  await as(U.sec, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom, date_paiement, commentaire)
    values ('${F.B}', '2026-2027', 40, 'VIREMENT', 'x', '${echB[0]}'::date + interval '10 hours', 'Virement automatique')`)
  const ap = (await as(U.sec, `select * from virements_a_valider() where virement_id = '${virB.id}'`)).rows.map((a) => a.echeance.toISOString().slice(0, 10))
  return echB.length >= 2 && !ap.includes(echB[0]) && ap.length === echB.length - 1
})
await ok('le valider quand même rattache le paiement existant : aucun 2e paiement', async () => {
  const avant = n(await db.query(`select * from payments where family_id = '${F.B}' and mode_paiement = 'VIREMENT' and not annule`))
  const r = (await as(U.sec, `select valider_virement('${virB.id}', '${echB[0]}', true) as r`)).rows[0].r
  const apres = n(await db.query(`select * from payments where family_id = '${F.B}' and mode_paiement = 'VIREMENT' and not annule`))
  const rec = (await db.query(`select payment_id from virements_recus where virement_id = '${virB.id}' and echeance = '${echB[0]}'`)).rows[0]
  return avant === apres && rec.payment_id === r.payment_id && r.reference
})
await refuse('puis une 2e validation du même mois est refusée', () => as(U.sec, `select valider_virement('${virB.id}', '${echB[0]}', true)`))
await ok('un autre mois, non payé, crée bien son paiement (une seule fois)', async () => {
  const avant = n(await db.query(`select * from payments where family_id = '${F.B}' and mode_paiement = 'VIREMENT' and not annule`))
  await as(U.sec, `select valider_virement('${virB.id}', '${echB[1]}', true)`)
  const apres = n(await db.query(`select * from payments where family_id = '${F.B}' and mode_paiement = 'VIREMENT' and not annule`))
  return apres === avant + 1 && n(await as(U.sec, `select * from virements_a_valider() where virement_id = '${virB.id}' and echeance = '${echB[1]}'`)) === 0
})

console.log('\nClasses (nom + professeur principal) et demandes d\'accès (migration 20)')
await ok('le directeur renomme une classe et désigne son professeur principal', async () => {
  await as(U.prof, `select modifier_classe('${C.c2}', 'Coran 3 B', '${P.p6}')`)
  const c = (await db.query(`select nom_classe, teacher_id from classes where id = '${C.c2}'`)).rows[0]
  const nom = (await as(P.p5, `select prof_principal('${C.c2}') as n`)).rows[0].n
  return c.nom_classe === 'Coran 3 B' && c.teacher_id === P.p6 && nom === 'Prof SIX'
})
await ok('l\'administrateur aussi', async () => { await as(U.admin, `select modifier_classe('${C.c2}', 'Coran 3 C', '${U.prof2}')`); return true })
await refuse('un professeur sans rôle de direction ne le fait pas directement', () => as(P.p6, `select modifier_classe('${C.c2}', 'X', null)`))
await refuse('deux classes ne portent pas le même nom', async () => { const a = (await db.query(`select nom_classe from classes where id = '${C.c1}'`)).rows[0].nom_classe; await as(U.admin, `select modifier_classe('${C.c2}', $1, null)`, [a.toUpperCase()]) })
await refuse('le professeur principal doit être un professeur', () => as(U.admin, `select modifier_classe('${C.c2}', 'Coran 3 C', '${U.famA}')`))
await refuse('une famille ne lit pas le professeur principal', async () => {
  if ((await as(U.famA, `select prof_principal('${C.c2}') as n`)).rows[0].n === null) throw new Error('nul')
})
const anonyme = async (sql, params) => {
  await db.exec(`set role anon; select set_config('request.jwt.sub', '', false);`)
  try { return await db.query(sql, params) } finally { await db.exec(`reset role; select set_config('request.jwt.sub', '', false)`) }
}
const demandeAcces = { nom: 'Diallo', prenom: 'Aminata', lien: 'MERE', nb_enfants: 2, email: 'Aminata@Exemple.fr', telephone: '06 12 34 56 78' }
await ok('sans compte, une maman demande l\'accès ; secrétariat et administrateur prévenus', async () => {
  await anonyme(`select demander_acces($1::jsonb)`, [JSON.stringify(demandeAcces)])
  const d = (await as(U.sec, `select * from demandes_acces`)).rows[0]
  return d.nom === 'DIALLO' && d.email === 'aminata@exemple.fr' && d.telephone === '0612345678' && d.statut === 'NOUVELLE'
    && n(await db.query(`select * from notifications where titre like 'Demande d''accès%' and profile_id in ('${U.sec}', '${U.admin}')`)) === 2
})
await refuse('anonyme : on ne lit pas les demandes', async () => {
  if (n(await anonyme(`select * from demandes_acces`)) === 0) throw new Error('vide')
})
await refuse('plus de 3 demandes par jour pour un même numéro sont refusées', async () => {
  for (let i = 0; i < 3; i++) await anonyme(`select demander_acces($1::jsonb)`, [JSON.stringify(demandeAcces)])
})
await refuse('un e-mail invalide est refusé', () => anonyme(`select demander_acces($1::jsonb)`, [JSON.stringify({ ...demandeAcces, telephone: '0700000000', email: 'pas-un-mail' })]))
await ok('le secrétariat marque la demande traitée (rattachée à une famille)', async () => {
  await as(U.sec, `update demandes_acces set statut = 'TRAITEE', family_id = '${F.A}'`)
  const d = (await db.query(`select statut, traite_par, traite_le from demandes_acces limit 1`)).rows[0]
  return d.statut === 'TRAITEE' && d.traite_par === U.sec && d.traite_le
})
await refuse('le contenu d\'une demande ne se modifie pas', () => as(U.sec, `update demandes_acces set telephone = '0000000000'`))
await refuse('une famille ne voit pas les demandes d\'accès', async () => { if (n(await as(U.famA, `select * from demandes_acces`)) === 0) throw new Error('vide') })
await refuse('le journal des envois d\'identifiants est inaccessible', async () => { if (n(await as(U.sec, `select * from envois_identifiants`)) === 0) throw new Error('vide') })

console.log('\nGroupes, nom personnel, calendrier, lien HelloAsso fixe (migration 21)')
await ok('le directeur range une classe dans les « grands »', async () => {
  await as(U.prof, `select modifier_classe('${C.c2}', 'Coran 3 C', '${U.prof2}', 'GRANDS')`)
  return (await db.query(`select groupe from classes where id = '${C.c2}'`)).rows[0].groupe === 'GRANDS'
})
await refuse('groupe inconnu refusé', () => as(U.prof, `select modifier_classe('${C.c2}', 'Coran 3 C', null, 'MOYENS')`))
await ok('un professeur donne à une classe un nom personnel, que lui seul voit', async () => {
  await as(P.p6, `insert into classes_alias (prof_id, class_id, alias) values ('${P.p6}', '${C.c2}', 'Mes grands du samedi')`)
  return n(await as(P.p6, `select * from classes_alias`)) === 1 && n(await as(P.p5, `select * from classes_alias`)) === 0
    && (await db.query(`select nom_classe from classes where id = '${C.c2}'`)).rows[0].nom_classe === 'Coran 3 C'
})
await refuse('un professeur ne nomme pas une classe pour un collègue', () =>
  as(P.p6, `insert into classes_alias (prof_id, class_id, alias) values ('${P.p5}', '${C.c2}', 'x')`))
let per
await ok('le directeur définit les vacances de la Toussaint et les jours de cours', async () => {
  per = (await as(U.prof, `insert into periodes_vacances (nom, debut, fin) values ('Toussaint', '2026-10-17', '2026-11-01') returning id`)).rows[0].id
  await as(U.prof, `insert into jours_cours (periode_id, jour) values ('${per}', '2026-10-17'), ('${per}', '2026-10-19'), ('${per}', '2026-10-22')`)
  return n(await as(P.p6, `select * from jours_cours`)) === 3
})
await refuse('un jour de cours hors de la période est refusé', () => as(U.prof, `insert into jours_cours values ('${per}', '2026-12-01')`))
await refuse('un professeur sans rôle de direction ne modifie pas le calendrier', () =>
  as(P.p6, `insert into periodes_vacances (nom, debut, fin) values ('X', '2026-12-19', '2027-01-03')`))
let libre
await ok('paiement par le lien fixe : rattaché par le secrétariat → paiement HELLOASSO enregistré', async () => {
  libre = (await db.query(`insert into paiements_helloasso_libres (order_id, form_slug, montant, date_paiement, payeur, email, family_suggeree)
    values (987, 'madrassa', 170, now(), 'Ali ALPHA', 'ali@exemple.fr', '${F.A}') returning id`)).rows[0].id
  const notif = n(await db.query(`select * from notifications where titre = 'Paiement HelloAsso à rattacher' and profile_id = '${U.sec}'`))
  const r = (await as(U.sec, `select rattacher_paiement_helloasso('${libre}', '${F.A}') as r`)).rows[0].r
  const p = (await db.query(`select mode_paiement, montant from payments where reference_recu = '${r.reference}'`)).rows[0]
  return notif === 1 && p.mode_paiement === 'HELLOASSO' && Number(p.montant) === 170
})
await refuse('un paiement déjà rattaché ne l\'est pas deux fois', () => as(U.sec, `select rattacher_paiement_helloasso('${libre}', '${F.A}')`))
await refuse('une famille ne voit ni ne rattache les paiements HelloAsso libres', async () => {
  if (n(await as(U.famA, `select * from paiements_helloasso_libres`)) === 0) throw new Error('vide')
})

// ---------- Migration 22 : verrouillage anonyme + purge RGPD ----------
await ok('anonyme : aucune fonction exécutable, sauf le formulaire de demande d\'accès', async () => {
  const r = await db.query(`select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`)
  const f = r.rows.map((x) => x.f)
  if (f.length !== 2 || !f.some((x) => x.startsWith('demander_acces')) || !f.includes('structure_publique()')) throw new Error(f.join(', '))
  return true
})
await ok('une fonction créée APRÈS coup n\'est pas exécutable par anon (droit par défaut fermé)', async () => {
  await db.exec(`create function public.fonction_future() returns int language sql as 'select 1'`)
  const r = (await db.query(`select has_function_privilege('anon', 'public.fonction_future()', 'execute') as x`)).rows[0].x
  await db.exec(`drop function public.fonction_future()`)
  return r === false
})
await refuse('anonyme : lecture directe d\'une table refusée (plus seulement vide)', () => anonyme(`select * from families`))
await refuse('anonyme : appel direct d\'une fonction de vie scolaire refusé', () => anonyme(`select liste_ecarts('tous', 5)`))
await refuse('connecté : une fonction de déclencheur n\'est pas appelable par l\'API', () => as(U.famA, `select trg_notifier_paiement()`))
await refuse('ni une famille ni le secrétariat ne lancent la purge RGPD', () => as(U.sec, `select purger_donnees_rgpd()`))
await ok('purge RGPD : radiés > 3 ans et familles inactives traités, données récentes intactes', async () => {
  const vieux = `now() - interval '4 years'`
  const fam = async (nom) => (await db.query(`insert into families (nom_famille, resp1_nom, resp1_prenom, resp1_lien, resp1_tel, email_principal, adresse_postale)
    values ('${nom}', '${nom}', 'Test', 'PERE', '0600000000', '${nom.toLowerCase()}@exemple.fr', '1 rue X') returning id`)).rows[0].id
  const fVide = await fam('PURGEVIDE'), fPaye = await fam('PURGEPAYE'), fRecente = await fam('PURGERECENTE')
  const uVide = '00000000-0000-0000-0000-00000000ee01', uPaye = '00000000-0000-0000-0000-00000000ee02'
  await db.query(`insert into auth.users (id) values ('${uVide}'), ('${uPaye}')`)
  await db.query(`insert into profiles (id, role, nom, family_id) values ('${uVide}', 'famille', 'PURGEVIDE', '${fVide}'), ('${uPaye}', 'famille', 'PURGEPAYE', '${fPaye}')`)
  await db.query(`insert into payments (family_id, annee_scolaire, date_paiement, montant, mode_paiement, encaisse_par_nom)
    values ('${fPaye}', '2022-2023', ${vieux}, 170, 'ESPECES', 'Test')`)
  const el = async (famille, statut, archive) => (await db.query(`insert into students (family_id, nom, prenom, statut) values ('${famille}', 'X', 'Y', '${statut}') returning id`)).rows[0].id
  const radieVieux = await el(fRecente, 'ARCHIVE'), radieRecent = await el(fRecente, 'ARCHIVE'), actif = await el(fRecente, 'ACTIF')
  await db.exec(`set session_replication_role = replica;
    update students set archive_le = ${vieux} where id = '${radieVieux}';
    update families set updated_at = ${vieux} where id in ('${fVide}', '${fPaye}');
    set session_replication_role = default;`)
  const bilan = (await db.query(`select purger_donnees_rgpd() as b`)).rows[0].b
  const existe = async (t, id) => n(await db.query(`select 1 from ${t} where id = '${id}'`)) === 1
  const paye = (await db.query(`select email_principal, adresse_postale, resp1_tel, nom_famille from families where id = '${fPaye}'`)).rows[0]
  return !(await existe('students', radieVieux)) && await existe('students', radieRecent) && await existe('students', actif)
    && !(await existe('families', fVide)) && await existe('families', fRecente)
    && paye.email_principal === null && paye.adresse_postale === null && paye.resp1_tel === '' && paye.nom_famille === 'PURGEPAYE'
    && !(await existe('auth.users', uVide)) && !(await existe('auth.users', uPaye))
    && n(await db.query(`select 1 from audit_log where action = 'PURGE_RGPD'`)) === 1 && bilan.eleves === 1
})
await ok('radiation : la date est posée automatiquement, et effacée en cas de réinscription', async () => {
  const id = (await db.query(`select id from students where statut = 'ACTIF' limit 1`)).rows[0].id
  await db.query(`update students set statut = 'ARCHIVE' where id = '${id}'`)
  const a = (await db.query(`select archive_le from students where id = '${id}'`)).rows[0].archive_le
  await db.query(`update students set statut = 'ACTIF' where id = '${id}'`)
  const b = (await db.query(`select archive_le from students where id = '${id}'`)).rows[0].archive_le
  return a !== null && b === null
})

await ok('classe sans cotisation : élève non compté, recalcul à l\'inscription et au changement de classe', async () => {
  const fam = (await db.query(`insert into families (nom_famille, resp1_nom, resp1_prenom, resp1_lien, resp1_tel)
    values ('EXEMPT', 'EXEMPT', 'Test', 'PERE', '0600000001') returning id`)).rows[0].id
  const cl = (await db.query(`insert into classes (nom_classe, annee_scolaire, exempte_cotisation) values ('FASL TEST 10A', '2026-2027', true) returning id`)).rows[0].id
  const e1 = (await db.query(`insert into students (family_id, nom, prenom) values ('${fam}', 'EXEMPT', 'Un') returning id`)).rows[0].id
  await db.query(`insert into students (family_id, nom, prenom) values ('${fam}', 'EXEMPT', 'Deux')`)
  const avant = await du(fam)                                   // 2 enfants = 340
  await db.query(`insert into class_students (class_id, student_id) values ('${cl}', '${e1}')`)
  const apres = await du(fam)                                   // 1 enfant compté = 170
  await db.query(`update classes set exempte_cotisation = false where id = '${cl}'`)
  const leve = await du(fam)                                    // de nouveau 340
  await db.query(`update classes set exempte_cotisation = true where id = '${cl}'`)
  await db.query(`delete from class_students where class_id = '${cl}'`)
  const sorti = await du(fam)
  return avant === 340 && apres === 170 && leve === 340 && sorti === 340
})
await ok('import : colonne « sans cotisation » des classes', async () => {
  await as(U.admin, `select importer_donnees('{"classes":[{"nom":"FASL IMPORT 10B","sans_cotisation":"true"}]}'::jsonb)`)
  return (await db.query(`select exempte_cotisation from classes where nom_classe = 'FASL IMPORT 10B'`)).rows[0]?.exempte_cotisation === true
})

await ok('exemption : 10B non comptée même avec la 9A ; HIFDH seule non comptée, HIFDH + 9A comptée', async () => {
  const fam = (await db.query(`insert into families (nom_famille, resp1_nom, resp1_prenom, resp1_lien, resp1_tel)
    values ('DOUBLE', 'DOUBLE', 'Test', 'PERE', '0600000002') returning id`)).rows[0].id
  const c10 = (await db.query(`insert into classes (nom_classe, annee_scolaire, exempte_cotisation) values ('FASL DOUBLE 10B', '2026-2027', true) returning id`)).rows[0].id
  const c9 = (await db.query(`insert into classes (nom_classe, annee_scolaire) values ('FASL DOUBLE 9A', '2026-2027') returning id`)).rows[0].id
  const ch = (await db.query(`insert into classes (nom_classe, annee_scolaire, complementaire) values ('HIFDH TEST', '2026-2027', true) returning id`)).rows[0].id
  const e = (await db.query(`insert into students (family_id, nom, prenom) values ('${fam}', 'DOUBLE', 'Une') returning id`)).rows[0].id
  const h = (await db.query(`insert into students (family_id, nom, prenom) values ('${fam}', 'DOUBLE', 'Hifdh') returning id`)).rows[0].id
  await db.query(`insert into class_students (class_id, student_id) values ('${c10}', '${e}'), ('${c9}', '${e}'), ('${ch}', '${h}')`)
  const a = await du(fam)                                       // 10B+9A non comptée, HIFDH seule non comptée : 0
  await db.query(`insert into class_students (class_id, student_id) values ('${c9}', '${h}')`)
  const b = await du(fam)                                       // HIFDH + 9A : comptée -> 170
  return a === 0 && b === 170
})
await ok('stagiaire : réglé par l\'administrateur seulement', async () => {
  await as(U.admin, `select definir_stagiaire('${U.prof}', true)`)
  const oui = (await db.query(`select stagiaire from profiles where id = '${U.prof}'`)).rows[0].stagiaire
  let refuse = false
  try { await as(U.sec, `select definir_stagiaire('${U.prof}', false)`) } catch { refuse = true }
  await as(U.admin, `select definir_stagiaire('${U.prof}', false)`)
  return oui === true && refuse
})

console.log('\nPaiements : modification, historique, suppression à double validation')
{
  const SEC2 = '00000000-0000-0000-0000-0000000000s2'.replace('s2', '22')
  await db.exec(`insert into auth.users (id) values ('${SEC2}');
    insert into profiles (id, role, nom, prenom, email) values ('${SEC2}', 'secretariat', 'Sec2', 'B', '0600000000@madrassa.invalid');
    update profiles set email = 'sec@ex.fr' where id = '${U.sec}'`)
  const p1 = (await as(U.sec, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom) values ('${F.B}','2026-2027',30,'ESPECES','TRESORIER Test') returning id`)).rows[0].id
  const modif = (uid, montant, motif = 'erreur de saisie') => as(uid, `select modifier_paiement('${p1}', '${F.B}', now(), ${montant}, 'CHEQUE', '123', 'TRESORIER Test', null, ${motif === null ? 'null' : `'${motif}'`})`)
  await ok('historique : paiement enregistré tracé', async () => n(await db.query(`select * from paiements_historique where payment_id='${p1}' and action='ENREGISTRE'`)) === 1)
  await ok('UPDATE direct sans effet (même admin)', async () => (await as(U.admin, `update payments set commentaire='x' where id='${p1}'`)).affectedRows === 0)
  await refuse('UPDATE même par le serveur hors fonction', () => db.query(`update payments set commentaire='x' where id='${p1}'`))
  await refuse('modification sans motif', () => modif(U.sec, 35, null))
  await refuse('un professeur ne modifie pas un paiement', () => modif(U.prof, 35))
  await refuse('une famille ne modifie pas un paiement', () => modif(U.famB, 35))
  await ok('le secrétariat modifie (35 €, chèque) avec motif', async () => { await modif(U.sec, 35); return Number((await db.query(`select montant from payments where id='${p1}'`)).rows[0].montant) === 35 })
  await ok('l\'admin modifie aussi', async () => { await modif(U.admin, 36, 'correction admin'); return true })
  await ok('historique : avant / après conservés', async () => {
    const h = (await db.query(`select * from paiements_historique where payment_id='${p1}' and action='MODIFIE' order by id`)).rows
    return h.length === 2 && Number(h[0].avant.montant) === 30 && Number(h[0].apres.montant) === 35 && h[0].motif === 'erreur de saisie'
  })
  await refuse('historique non modifiable', () => db.query(`update paiements_historique set motif='x' where payment_id='${p1}'`))
  await refuse('historique non effaçable', () => db.query(`delete from paiements_historique where payment_id='${p1}'`))
  await refuse('suppression : 2 membres avec e-mail exigés (le 2e n\'a qu\'un identifiant téléphone)', () =>
    db.query(`select * from creer_demande_suppression('${p1}', 'doublon', '${U.admin}')`))
  await db.exec(`update profiles set email_contact = 'sec2@ex.fr' where id = '${SEC2}'`)
  await refuse('le client ne peut pas créer lui-même la demande (jetons)', () => as(U.admin, `select * from creer_demande_suppression('${p1}', 'doublon', '${U.admin}')`))
  await refuse('le client ne voit pas les jetons hachés', () => as(U.sec, `select token_hash from suppressions_paiement_validations`))
  const jetons = (await db.query(`select * from creer_demande_suppression('${p1}', 'doublon du reçu', '${U.admin}')`)).rows
  await ok('demande (par l\'admin) : un lien par membre du secrétariat', async () => jetons.length === 2 && jetons.every((j) => j.jeton.length === 64))
  await refuse('2e demande simultanée refusée', () => db.query(`select * from creer_demande_suppression('${p1}', 'encore', '${U.admin}')`))
  await refuse('modification bloquée pendant la demande', () => modif(U.sec, 40))
  await ok('détail visible avec le lien', async () => (await db.query(`select voir_demande_suppression('${jetons[0].jeton}') as d`)).rows[0].d.famille === 'BETA')
  await refuse('lien invalide', () => db.query(`select decider_suppression_paiement('faux', true)`))
  await ok('1re validation : paiement toujours là', async () => {
    const r = (await db.query(`select decider_suppression_paiement('${jetons[0].jeton}', true) as r`)).rows[0].r
    return r.statut === 'EN_ATTENTE' && !(await db.query(`select annule from payments where id='${p1}'`)).rows[0].annule
  })
  await ok('même lien cliqué 2 fois : ne compte qu\'une fois', async () => {
    await db.query(`select decider_suppression_paiement('${jetons[0].jeton}', true)`)
    return !(await db.query(`select annule from payments where id='${p1}'`)).rows[0].annule
  })
  await ok('2e validation : paiement supprimé (annulé, conservé)', async () => {
    const r = (await db.query(`select decider_suppression_paiement('${jetons[1].jeton}', true) as r`)).rows[0].r
    const p = (await db.query(`select * from payments where id='${p1}'`)).rows[0]
    return r.statut === 'VALIDEE' && p.annule && /validé par/.test(p.annule_motif) && p.annule_le
  })
  await ok('historique complet (enregistré, 2 modifs, demande, 2 validations, suppression)', async () =>
    (await db.query(`select string_agg(action, ',' order by id) a from paiements_historique where payment_id='${p1}'`)).rows[0].a
      === 'ENREGISTRE,MODIFIE,MODIFIE,SUPPRESSION_DEMANDEE,SUPPRESSION_VALIDEE_PAR,SUPPRESSION_VALIDEE_PAR,SUPPRIME')
  await refuse('paiement supprimé : plus modifiable', () => modif(U.admin, 50))
  const p2 = (await as(U.sec, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom) values ('${F.B}','2026-2027',20,'ESPECES','x') returning id`)).rows[0].id
  const j2 = (await db.query(`select * from creer_demande_suppression('${p2}', 'test refus', '${U.sec}')`)).rows
  await ok('un refus clôt la demande, paiement conservé', async () => {
    await db.query(`select decider_suppression_paiement('${j2[0].jeton}', true)`)
    const r = (await db.query(`select decider_suppression_paiement('${j2[1].jeton}', false) as r`)).rows[0].r
    return r.statut === 'REFUSEE' && !(await db.query(`select annule from payments where id='${p2}'`)).rows[0].annule
  })
  await ok('abandon d\'une demande par le secrétariat', async () => {
    const d = (await db.query(`select * from creer_demande_suppression('${p2}', 'test abandon', '${U.sec}')`)).rows[0].demande_id
    await as(U.sec, `select abandonner_suppression_paiement('${d}')`)
    return (await db.query(`select statut from suppressions_paiement where id='${d}'`)).rows[0].statut === 'ABANDONNEE'
  })
}

console.log('\nFiche famille, infos manquantes, incidents, bulletins (migration 28)')
{
  const code = async () => (await as(U.sec, `insert into families (nom_famille, resp1_nom, resp1_prenom, resp1_lien, resp1_lien_precision, tel_domicile)
    values ('AUTO', 'AUTO', 'Awa', 'AUTRE', 'Grand-mère', '02 54 00 00 00') returning code_famille`)).rows[0].code_famille
  const c1 = await code(), c2 = await code()
  await ok('code famille attribué automatiquement et à la suite', async () => /^F\d{3}$/.test(c1) && Number(c2.slice(1)) === Number(c1.slice(1)) + 1)
  await ok('code saisi conservé (en majuscules)', async () =>
    (await as(U.sec, `insert into families (code_famille, nom_famille, resp1_nom, resp1_prenom, resp1_lien) values ('f900', 'X', 'X', 'X', 'PERE') returning code_famille`)).rows[0].code_famille === 'F900')
  await ok('infos manquantes visibles des professeurs (date / genre / téléphone)', async () => {
    const r = await as(P.p5, 'select * from infos_manquantes()')
    return r.rows.some((x) => x.prenom === 'Sofia' && !x.genre) && r.rows.some((x) => x.sans_telephone) && r.rows.every((x) => !x.date_naissance || !x.genre || x.sans_telephone || x.sans_famille)
  })
  await ok('une famille ne voit pas les infos manquantes', async () => n(await as(U.famA, 'select * from infos_manquantes()')) === 0)
  await ok('le professeur complète une date et un genre VIDES', async () => {
    await as(P.p5, `select completer_eleve('20000000-0000-0000-0000-0000000000dd', '2018-05-04', 'F')`)
    const s = (await db.query(`select date_naissance, genre from students where id='20000000-0000-0000-0000-0000000000dd'`)).rows[0]
    return s.genre === 'F' && s.date_naissance !== null
  })
  await refuse('mais ne remplace pas une valeur existante', () => as(P.p5, `select completer_eleve('${S.a1}', '2014-01-01', null)`))
  await refuse('date de naissance future refusée', () => as(P.p5, `select completer_eleve('${S.b1}', current_date + 3, null)`))
  await refuse('une famille ne complète pas', () => as(U.famA, `select completer_eleve('${S.b1}', null, 'M')`))
  await ok('incident ajouté par un professeur (nom de l\'auteur noté)', async () =>
    (await as(P.p5, `insert into incidents (student_id, class_id, categorie, description) values ('${S.a2}', '${C.c2}', 'COMPORTEMENT', 'Bavardages répétés') returning saisi_nom`)).rows[0].saisi_nom !== null)
  await ok('incidents visibles du personnel, pas des familles', async () =>
    n(await as(U.sec, 'select * from incidents')) === 1 && n(await as(U.famA, 'select * from incidents')) === 0)
  await refuse('une famille n\'ajoute pas d\'incident', () =>
    as(U.famA, `insert into incidents (student_id, categorie, description, saisi_par) values ('${S.a2}', 'AUTRE', 'test', '${U.famA}')`))
  await ok('un autre professeur ne supprime pas l\'incident d\'un collègue', async () => (await as(P.p6, 'delete from incidents')).affectedRows === 0)
  await ok('l\'auteur le supprime', async () => (await as(P.p5, 'delete from incidents')).affectedRows === 1)
  await ok('bulletin : appréciations enregistrées puis modifiées', async () => {
    await as(P.p5, `insert into bulletins (student_id, class_id, periode, appreciations, appreciation_generale) values ('${S.a2}', '${C.c2}', 'T1', '{"Coran":"Très bien"}', 'Bon trimestre')`)
    await as(P.p6, `update bulletins set appreciation_generale = 'Excellent trimestre' where student_id = '${S.a2}'`)
    const b = (await db.query(`select * from bulletins where student_id = '${S.a2}'`)).rows[0]
    return b.appreciation_generale === 'Excellent trimestre' && b.maj_par === P.p6 && b.appreciations.Coran === 'Très bien'
  })
  await ok('bulletins invisibles des familles', async () => n(await as(U.famA, 'select * from bulletins')) === 0)
  await refuse('période inconnue refusée', () => as(P.p5, `insert into bulletins (student_id, class_id, periode) values ('${S.a1}', '${C.c1}', 'T9')`))
  await ok('bulletins annuel, semestriel et mensuel acceptés (migration 50)', async () => {
    for (const per of ['ANNEE', 'S2', 'M11']) await as(P.p5, `insert into bulletins (student_id, class_id, periode) values ('${S.a1}', '${C.c1}', '${per}')`)
    return n(await db.query(`select * from bulletins where student_id = '${S.a1}' and periode in ('ANNEE', 'S2', 'M11')`)) === 3
  })
  await refuse('mois 13 refusé', () => as(P.p5, `insert into bulletins (student_id, class_id, periode) values ('${S.a1}', '${C.c1}', 'M13')`))
  await ok('nom arabe de la structure réglable par l\'admin', async () => {
    await as(U.admin, `select modifier_structure('{"nom_arabe": " مدرسة التوبة "}'::jsonb)`)
    return (await db.query('select nom_arabe from parametres where id = 1')).rows[0].nom_arabe === 'مدرسة التوبة'
  })
}

console.log('\nStatut des professeurs : Professeur / Ustadha / Stagiaire (migration 29)')
{
  await ok('l\'admin passe un professeur « Ustadha » puis « Stagiaire »', async () => {
    await as(U.admin, `select definir_statut_prof('${P.p6}', 'USTADHA')`)
    const a = (await db.query(`select statut_prof, stagiaire from profiles where id='${P.p6}'`)).rows[0]
    await as(U.admin, `select definir_statut_prof('${P.p6}', 'STAGIAIRE')`)
    const b = (await db.query(`select statut_prof, stagiaire from profiles where id='${P.p6}'`)).rows[0]
    return a.statut_prof === 'USTADHA' && !a.stagiaire && b.statut_prof === 'STAGIAIRE' && b.stagiaire
  })
  await refuse('le secrétariat ne change pas le statut', () => as(U.sec, `select definir_statut_prof('${P.p6}', 'PROFESSEUR')`))
  await refuse('statut inconnu', () => as(U.admin, `select definir_statut_prof('${P.p6}', 'CHEF')`))
  await ok('une stagiaire fait des demandes comme un professeur', async () =>
    n(await as(P.p6, `insert into pending_changes (table_cible, action, record_id, donnees_proposees) values ('student','MODIFICATION','${S.a2}','{"prenom":"Ayah"}') returning *`)) === 1)
  await ok('mais ne voit ni ne valide les demandes des autres', async () =>
    n(await as(P.p6, `select * from pending_changes where auteur_id <> '${P.p6}'`)) === 0
    && (await as(P.p6, `update pending_changes set statut = 'APPROUVE' where auteur_id <> '${P.p6}'`)).affectedRows === 0)
  await ok('la professeure « mêmes droits que le directeur » (adjointe) voit les demandes', async () =>
    n(await as(U.prof2, `select * from pending_changes where role_auteur = 'professeur'`)) > 0)
}

console.log('\nAccueil / do\'as et effectifs (migrations 30-31 : désignation par la direction)')
{
  await db.exec(`delete from periodes_vacances`)
  const samedis = (await db.query(`select jour::text j from jours_de_cours(current_date + 1, current_date + 40) where extract(dow from jour) = 6 order by 1`)).rows.map((r) => r.j)
  const S1 = samedis[0], S2 = samedis[1]
  const pm = async (d, c, r) => (await db.query(`select prof_id from permanences where date_seance = '${d}' and creneau = '${c}' and role = '${r}'`)).rows[0]?.prof_id ?? null
  await refuse('un professeur simple ne modifie pas l\'emploi du temps', () =>
    as(P.p4, `insert into emploi_du_temps (prof_id, jour, creneau) values ('${P.p4}', 6, 'MATIN')`))
  await ok('emploi du temps saisi : personne n\'est désigné automatiquement', async () => {
    await as(U.prof2, `insert into emploi_du_temps (prof_id, jour, creneau, class_id) values
      ('${P.p4}', 6, 'MATIN', '${C.c1}'), ('${P.p6}', 6, 'MATIN', '${C.c2}'),
      ('${P.p5}', 6, 'MATIN', null), ('${P.p5}', 6, 'APRES_MIDI', '${C.c1}'), ('${U.prof2}', 6, 'APRES_MIDI', '${C.c2}')`)
    return n(await db.query(`select * from permanences`)) === 0
  })
  await ok('la direction désigne l\'accueil et les do\'as', async () => {
    await as(U.prof2, `select choisir_permanence('${S1}', 'MATIN', 'ACCUEIL', '${P.p4}')`)
    await as(U.prof2, `select choisir_permanence('${S1}', 'MATIN', 'DOUA', '${P.p6}')`)
    return (await pm(S1, 'MATIN', 'ACCUEIL')) === P.p4 && (await pm(S1, 'MATIN', 'DOUA')) === P.p6
  })
  await refuse('pas la même personne pour les 2 rôles du même créneau', () => as(U.prof2, `select choisir_permanence('${S1}', 'MATIN', 'DOUA', '${P.p4}')`))
  await ok('modifier puis retirer', async () => {
    await as(U.prof2, `select choisir_permanence('${S1}', 'MATIN', 'DOUA', '${P.p5}')`)
    const a = await pm(S1, 'MATIN', 'DOUA')
    await as(U.prof2, `select choisir_permanence('${S1}', 'MATIN', 'DOUA', null)`)
    return a === P.p5 && (await pm(S1, 'MATIN', 'DOUA')) === null
  })
  await refuse('un professeur simple ne désigne pas', () => as(P.p4, `select choisir_permanence('${S1}', 'MATIN', 'DOUA', '${P.p4}')`))
  await ok('calendrier de présence : rouge (absente) puis vert (présente)', async () => {
    await as(U.prof2, `select definir_presence_prof('${P.p4}', '${S2}', 'MATIN', false)`)
    const absente = n(await db.query(`select * from absences_profs where prof_id = '${P.p4}' and date_absence = '${S2}'`)) === 1
    const presents = (await db.query(`select prof_id from profs_presents('${S2}', 'MATIN')`)).rows.map((r) => r.prof_id)
    await as(U.prof2, `select definir_presence_prof('${P.p4}', '${S2}', 'MATIN', true)`)
    return absente && !presents.includes(P.p4) && n(await db.query(`select * from absences_profs where prof_id = '${P.p4}' and date_absence = '${S2}'`)) === 0
  })
  await refuse('un professeur simple ne change pas les présences', () => as(P.p4, `select definir_presence_prof('${P.p6}', '${S2}', 'MATIN', false)`))
  await ok('remplaçante qui a déjà une classe = fusion (2 classes au même créneau)', async () => {
    await as(U.prof2, `insert into absences_profs (prof_id, date_absence, creneau, motif, remplacante_id) values ('${P.p4}', '${S2}', 'MATIN', 'Malade', '${P.p5}')`)
    return (await db.query(`select * from profs_presents('${S2}', 'MATIN')`)).rows.filter((p) => p.prof_id === P.p5).length === 2
  })
  await ok('planning visible des professeurs, pas des familles', async () =>
    n(await as(P.p4, 'select * from permanences')) > 0 && n(await as(U.famA, 'select * from permanences')) === 0)
  await ok('rappel la veille : une notification (avec e-mail) par personne désignée', async () => {
    const veille = (await db.query(`select count(*)::int c from permanences where date_seance = current_date + 1`)).rows[0].c
    return (await db.query(`select rappeler_permanences() n`)).rows[0].n === veille
  })
}

console.log('\nCompte école de la direction (migration 38)')
{
  const E = '00000000-0000-0000-0000-0000000000e1'
  await db.exec(`insert into auth.users (id) values ('${E}');
    insert into profiles (id, role, nom, prenom, direction, compte_ecole) values ('${E}', 'professeur', 'MADRASSA', 'Administration', 'DIRECTEUR', true)`)
  await ok('deux directeurs : le directeur et le compte école', async () =>
    n(await db.query(`select * from profiles where direction = 'DIRECTEUR'`)) === 2)
  await ok('le compte école a les droits de directeur (whoami, écarts, équipe)', async () =>
    (await as(E, 'select whoami() as w')).rows[0].w.direction === 'DIRECTEUR' && n(await as(E, 'select * from professeurs_equipe()')) >= 4)
  await ok('il nomme et retire un adjoint comme le directeur', async () => {
    await as(E, `select definir_direction('${P.p4}', 'ADJOINT')`)
    const a = (await db.query(`select direction from profiles where id = '${P.p4}'`)).rows[0].direction === 'ADJOINT'
    await as(E, `select definir_direction('${P.p4}', null)`)
    return a && (await db.query(`select direction from profiles where id = '${P.p4}'`)).rows[0].direction === null
  })
  await ok('absent des listes de professeurs (équipe, contacts)', async () =>
    !(await as(U.prof, 'select id from professeurs_equipe()')).rows.some((r) => r.id === E)
    && !(await as(U.admin, 'select id from contacts_profs()')).rows.some((r) => r.id === E))
  await ok('changer de directeur ne lui retire pas ses droits', async () => {
    await as(U.admin, `select definir_direction('${P.p5}', 'DIRECTEUR')`)
    const r = (await db.query(`select id, direction from profiles where direction = 'DIRECTEUR'`)).rows.map((x) => x.id).sort()
    await as(U.admin, `select definir_direction('${U.prof}', 'DIRECTEUR')`)
    return r.length === 2 && r.includes(E) && r.includes(P.p5)
  })
  await refuse('le directeur ne lui retire pas ses droits', () => as(U.prof, `select definir_direction('${E}', null)`))
  await refuse('pas de 2e directeur « normal »', () => db.query(`update profiles set direction = 'DIRECTEUR' where id = '${P.p6}'`))
}

console.log('\nÉlève absent à une évaluation (migration 39)')
await ok('le professeur enregistre un élève absent (sans note)', async () =>
  n(await as(U.prof, `insert into grades (student_id, class_id, matiere, intitule, note, absent) values ('${S.a2}','${C.c2}','Lecture','Contrôle abs',null,true) returning *`)) === 1)
await refuse('pas de note pour un élève absent', () =>
  as(U.prof, `insert into grades (student_id, class_id, matiere, intitule, note, absent) values ('${S.a2}','${C.c2}','Lecture','Contrôle abs 2',12,true)`))

console.log('\nSuppression d\'une évaluation et matières retirées (migrations 40-41)')
{
  await as(U.prof, `insert into grades (student_id, class_id, matiere, intitule, note) values ('${S.a2}','${C.c2}','Lecture','Erreur',5)`)
  await as(P.p5, `update grades set note = 6 where intitule = 'Erreur'`)
  await ok('le créateur reste le même après modification par un autre professeur', async () =>
    (await db.query(`select cree_par from grades where intitule = 'Erreur'`)).rows[0].cree_par === U.prof)
  await refuse('un autre professeur ne supprime pas l\'évaluation', () =>
    as(P.p5, `select supprimer_evaluation('${C.c2}', current_date, 'Lecture', 'Erreur')`))
  await ok('ni ligne à ligne', async () => n(await as(P.p5, `delete from grades where intitule = 'Erreur' returning *`)) === 0)
  await ok('le professeur qui l\'a créée la supprime', async () =>
    (await as(U.prof, `select supprimer_evaluation('${C.c2}', current_date, 'Lecture', 'Erreur') n`)).rows[0].n === 1
    && n(await db.query(`select * from grades where intitule = 'Erreur'`)) === 0)
  await ok('l\'administrateur supprime l\'évaluation d\'un professeur', async () => {
    await as(U.prof, `insert into grades (student_id, class_id, matiere, intitule, note) values ('${S.a2}','${C.c2}','Lecture','Erreur 2',5)`)
    return (await as(U.admin, `select supprimer_evaluation('${C.c2}', current_date, 'Lecture', 'Erreur 2') n`)).rows[0].n === 1
  })
  // Migration 46 : renommer une évaluation (notes conservées)
  await as(U.prof, `insert into grades (student_id, class_id, matiere, intitule, note) values ('${S.a2}','${C.c2}','Lecture','Renommer',7)`)
  await refuse('un autre professeur ne renomme pas l\'évaluation', () =>
    as(P.p5, `select modifier_evaluation('${C.c2}', current_date, 'Lecture', 'Renommer', 'X', 'Lecture', current_date)`))
  await ok('le créateur renomme intitulé et matière, la note reste', async () => {
    const r = (await as(U.prof, `select modifier_evaluation('${C.c2}', current_date, 'Lecture', 'Renommer', ' Dictée 1 ', 'Écriture', current_date) n`)).rows[0].n
    const g = (await db.query(`select * from grades where intitule = 'Dictée 1'`)).rows
    return r === 1 && g.length === 1 && g[0].matiere === 'Écriture' && Number(g[0].note) === 7 && g[0].cree_par === U.prof
  })
  await refuse('pas de fusion avec une évaluation existante', async () => {
    await as(U.prof, `insert into grades (student_id, class_id, matiere, intitule, note) values ('${S.a2}','${C.c2}','Écriture','Dictée 2',8)`)
    return as(U.prof, `select modifier_evaluation('${C.c2}', current_date, 'Écriture', 'Dictée 1', 'Dictée 2', 'Écriture', current_date)`)
  })
  await ok('l\'administrateur renomme l\'évaluation d\'un professeur', async () =>
    (await as(U.admin, `select modifier_evaluation('${C.c2}', current_date, 'Écriture', 'Dictée 2', 'Dictée 3', 'Écriture', current_date) n`)).rows[0].n === 1)
  await ok('le créateur change barème, coefficient et type (examen), la note reste', async () => {
    const r = (await as(U.admin, `select modifier_evaluation('${C.c2}', current_date, 'Écriture', 'Dictée 3', 'Dictée 3', 'Écriture', current_date, 10, 2, 'EXAMEN') n`)).rows[0].n
    const g = (await db.query(`select * from grades where intitule = 'Dictée 3'`)).rows[0]
    return r === 1 && Number(g.bareme) === 10 && Number(g.coefficient) === 2 && g.type_eval === 'EXAMEN' && Number(g.note) === 8
  })
  await refuse('barème plus petit qu\'une note saisie : refusé', () =>
    as(U.admin, `select modifier_evaluation('${C.c2}', current_date, 'Écriture', 'Dictée 3', 'Dictée 3', 'Écriture', current_date, 5, null, null)`))
  await refuse('type d\'évaluation inconnu : refusé', () =>
    as(U.admin, `select modifier_evaluation('${C.c2}', current_date, 'Écriture', 'Dictée 3', 'Dictée 3', 'Écriture', current_date, null, null, 'ORAL')`))
  await ok('type « non précisé » (SIMPLE) accepté', async () => {
    await as(U.admin, `select modifier_evaluation('${C.c2}', current_date, 'Écriture', 'Dictée 3', 'Dictée 3', 'Écriture', current_date, null, null, 'SIMPLE')`)
    return (await db.query(`select type_eval from grades where intitule = 'Dictée 3'`)).rows[0].type_eval === 'SIMPLE'
  })
  await db.query(`delete from grades where intitule in ('Dictée 1', 'Dictée 3')`)
  const notesLecture = async () => n(await db.query(`select * from grades where matiere = 'Lecture'`))
  const avant = await notesLecture()
  await ok('un professeur retire une matière : pour lui seul', async () =>
    (await as(U.prof2, `select masquer_matiere('Lecture') r`)).rows[0].r === 'MOI'
    && n(await as(U.prof2, 'select * from matieres_masquees')) === 1 && n(await as(U.prof, 'select * from matieres_masquees')) === 0)
  await ok('l\'administrateur retire une matière : pour tout le monde', async () =>
    (await as(U.admin, `select masquer_matiere('Coran') r`)).rows[0].r === 'TOUS'
    && n(await as(U.prof, `select * from matieres_masquees where matiere = 'Coran'`)) === 1)
  await ok('retirer une matière ne supprime ni notes ni évaluations', async () => (await notesLecture()) === avant && avant > 0)
  await ok('la remettre', async () => { await as(U.prof2, `select masquer_matiere('Lecture', false)`); return n(await as(U.prof2, `select * from matieres_masquees where matiere = 'Lecture'`)) === 0 })
  await refuse('pas d\'écriture directe dans la table', () => as(U.prof, `insert into matieres_masquees (matiere) values ('X')`))
}

console.log('\nDroits sur une évaluation : créatrice, collègues autorisés, direction (migration 51)')
{
  await as(P.p5, `insert into grades (student_id, class_id, matiere, intitule, note, bareme) values ('${S.a2}','${C.c2}','Doua','Droits',7,10)`)
  const note = async () => Number((await db.query(`select note from grades where intitule = 'Droits'`)).rows[0].note)
  await ok('une collègue non autorisée ne modifie pas la note', async () => { await as(P.p6, `update grades set note = 2 where intitule = 'Droits'`); return (await note()) === 7 })
  await ok('mais elle la voit (lecture seule)', async () => n(await as(P.p6, `select * from grades where intitule = 'Droits'`)) === 1)
  await refuse('ni n\'ajoute de ligne à son évaluation', () => as(P.p6, `insert into grades (student_id, class_id, matiere, intitule, note) values ('${S.a1}','${C.c2}','Doua','Droits',5)`))
  await refuse('ni ne change son barème', () => as(P.p6, `select modifier_evaluation('${C.c2}', current_date, 'Doua', 'Droits', 'Droits', 'Doua', current_date, 20, null, null)`))
  await refuse('ni ne s\'autorise elle-même', () => as(P.p6, `select partager_evaluation('${C.c2}', current_date, 'Doua', 'Droits', array['${P.p6}']::uuid[])`))
  await ok('la créatrice autorise sa collègue', async () =>
    (await as(P.p5, `select partager_evaluation('${C.c2}', current_date, 'Doua', 'Droits', array['${P.p6}']::uuid[]) n`)).rows[0].n === 1)
  await ok('la collègue autorisée modifie la note et le barème', async () => {
    await as(P.p6, `update grades set note = 8 where intitule = 'Droits'`)
    await as(P.p6, `select modifier_evaluation('${C.c2}', current_date, 'Doua', 'Droits', 'Droits', 'Doua', current_date, 20, null, null)`)
    const g = (await db.query(`select * from grades where intitule = 'Droits'`)).rows[0]
    return Number(g.note) === 8 && Number(g.bareme) === 20 && g.cree_par === P.p5
  })
  await ok('une ligne ajoutée par la collègue reste à la créatrice, avec le même barème', async () => {
    await as(P.p6, `insert into grades (student_id, class_id, matiere, intitule, note, bareme) values ('${S.a1}','${C.c2}','Doua','Droits',5,10)`)
    const g = (await db.query(`select * from grades where intitule = 'Droits' and student_id = '${S.a1}'`)).rows[0]
    return g.cree_par === P.p5 && Number(g.bareme) === 20 && g.co_editeurs.includes(P.p6)
  })
  await ok('la collègue autorisée ne change pas la liste des autorisés en direct', async () => {
    await as(P.p6, `update grades set co_editeurs = '{}' where intitule = 'Droits'`)
    return n(await db.query(`select * from grades where intitule = 'Droits' and '${P.p6}' = any(co_editeurs)`)) === 2
  })
  await refuse('la collègue autorisée ne supprime pas l\'évaluation', () => as(P.p6, `select supprimer_evaluation('${C.c2}', current_date, 'Doua', 'Droits')`))
  await ok('la créatrice retire l\'autorisation', async () => {
    await as(P.p5, `select partager_evaluation('${C.c2}', current_date, 'Doua', 'Droits', '{}'::uuid[])`)
    await as(P.p6, `update grades set note = 1 where intitule = 'Droits'`)
    return n(await db.query(`select * from grades where intitule = 'Droits' and note = 1`)) === 0
  })
  await ok('la direction modifie toujours', async () => {
    await as(U.prof, `update grades set note = 9 where intitule = 'Droits' and student_id = '${S.a2}'`)
    return n(await db.query(`select * from grades where intitule = 'Droits' and note = 9`)) === 1
  })
  await ok('tout professeur voit la liste des collègues', async () => n(await as(P.p6, 'select * from collegues_professeurs()')) >= 3)
  await ok('la direction supprime l\'évaluation d\'une collègue', async () =>
    (await as(U.prof2, `select supprimer_evaluation('${C.c2}', current_date, 'Doua', 'Droits') n`)).rows[0].n === 2)
}

console.log('\nDouble authentification (admin / secrétariat)')
{
  const asAal1 = (uid, sql) => as(uid, sql, undefined, 'aal1')
  await ok('admin sans code : whoami vide', async () => n(await asAal1(U.admin, 'select whoami() w where whoami() is not null')) === 0)
  await ok('admin sans code : aucune famille visible', async () => n(await asAal1(U.admin, 'select * from families')) === 0)
  await ok('secrétariat sans code : aucun paiement visible', async () => n(await asAal1(U.sec, 'select * from payments')) === 0)
  await ok('secrétariat sans code : sait qu\'il doit saisir le code', async () => (await asAal1(U.sec, 'select double_auth_requise() r')).rows[0].r === true)
  await ok('secrétariat avec code : familles visibles', async () => n(await as(U.sec, 'select * from families')) >= 2)
  await ok('famille sans code : inchangé', async () => { const k = n(await asAal1(U.famA, 'select * from students')); return k > 0 && k === n(await as(U.famA, 'select * from students')) })
  await ok('professeur sans code : inchangé', async () => n(await asAal1(U.prof, 'select * from classes')) >= 1)
}
console.log('\nRéinscriptions et nouvelles inscriptions (migration 43)')
{
  const R = { famG: '00000000-0000-0000-0000-0000000000a7', famH: '00000000-0000-0000-0000-0000000000a8', dir: '00000000-0000-0000-0000-0000000000a9' }
  const FG = '10000000-0000-0000-0000-0000000000a7', FH = '10000000-0000-0000-0000-0000000000a8'
  const SG = '20000000-0000-0000-0000-0000000000a7', SH = '20000000-0000-0000-0000-0000000000a8', SG2 = '20000000-0000-0000-0000-0000000000b7'
  const annee = (await db.query('select annee_courante a from parametres')).rows[0].a
  const cible = (await db.query(`select annee_suivante('${annee}') a`)).rows[0].a
  await db.exec(`
    insert into auth.users (id) values ('${R.famG}'), ('${R.famH}'), ('${R.dir}');
    insert into families (id, nom_famille, resp1_nom, resp1_prenom, resp1_lien, resp1_tel) values
      ('${FG}', 'GAMMA', 'GAMMA', 'Gil', 'PERE', '0633333333'), ('${FH}', 'HOTEL', 'HOTEL', 'Hind', 'MERE', '0644444444');
    insert into profiles (id, role, nom, family_id) values ('${R.famG}', 'famille', 'GAMMA', '${FG}'), ('${R.famH}', 'famille', 'HOTEL', '${FH}');
    insert into profiles (id, role, nom, direction) values ('${R.dir}', 'professeur', 'Directeur adjoint', 'ADJOINT');
    insert into students (id, family_id, nom, prenom) values ('${SG}', '${FG}', 'GAMMA', 'Ghali'), ('${SG2}', '${FG}', 'GAMMA', 'Gaya'), ('${SH}', '${FH}', 'HOTEL', 'Hamza');
    insert into class_students values ('${C.c1}', '${SG}'), ('${C.c1}', '${SH}');
    insert into cotisations (family_id, annee_scolaire, montant_du) values ('${FG}', '${annee}', 0), ('${FH}', '${annee}', 200)
      on conflict (family_id, annee_scolaire) do update set montant_du = excluded.montant_du;
  `)
  const demander = (uid, fam, st, re = true, eleve = null) =>
    as(uid, `select demander_inscription($1, $2, $3, $4, $5::jsonb) r`, [cible, fam, st, re, eleve ? JSON.stringify(eleve) : null]).then((x) => x.rows[0].r)
  const liste = async (uid) => (await as(uid, `select liste_inscriptions($1) r`, [cible])).rows[0].r

  await refuse('campagne fermée : la famille ne peut rien demander', () => demander(R.famG, FG, SG))
  await refuse('le secrétariat n\'ouvre pas la campagne', () => as(U.sec, `select ouvrir_campagne($1)`, [cible]))
  await ok('l\'administrateur ouvre la campagne de l\'année suivante', async () => (await as(U.admin, `select ouvrir_campagne() a`)).rows[0].a === cible)
  await ok('la direction fixe la date limite', async () => { await as(R.dir, `select fixer_date_limite($1, current_date + 30)`, [cible]); return true })
  await refuse('une famille ne fixe pas la date limite', () => as(R.famG, `select fixer_date_limite($1, current_date + 60)`, [cible]))
  await refuse('notice RGPD non validée : demande refusée', () => demander(R.famG, FG, SG))
  await ok('non-réinscription possible sans notice', async () => (await demander(R.famG, FG, SG2, false)).statut === 'NON_REINSCRIT')
  await refuse('une famille ne valide pas la notice d\'une autre', () => as(R.famG, `select accepter_notice('${FH}', true)`))
  await ok('la famille valide la notice dans l\'application (preuve : compte, version, santé)', async () => {
    const r = (await as(R.famG, `select accepter_notice('${FG}', true) r`)).rows[0].r
    const c = (await db.query(`select * from consentements_rgpd where family_id = '${FG}'`)).rows[0]
    return r.a_jour === true && c.mode === 'APPLI' && c.profile_id === R.famG && c.sante_ok === true && !!c.version
  })
  await ok('notice papier signée, saisie par le secrétariat', async () => (await as(U.sec, `select accepter_notice('${FH}') r`)).rows[0].r.mode === 'PAPIER')
  await ok('la direction ne lit pas les consentements', async () => n(await as(R.dir, 'select * from consentements_rgpd')) === 0)
  await ok('famille à jour : réinscription validée directement', async () => (await demander(R.famG, FG, SG)).statut === 'VALIDEE')
  await ok('famille : non-réinscription d\'un autre enfant', async () => (await demander(R.famG, FG, SG2, false)).statut === 'NON_REINSCRIT')
  await refuse('une famille ne réinscrit pas l\'enfant d\'une autre', () => demander(R.famG, FH, SH))
  await ok('famille à jour : nouvel enfant en attente de validation', async () =>
    (await demander(R.famG, FG, null, true, { nom: 'gamma', prenom: 'gael', date_naissance: '2019-05-01', genre: 'M' })).statut === 'EN_ATTENTE')
  await ok('famille en impayé : LISTE D\'ATTENTE', async () => (await demander(R.famH, FH, SH)).statut === 'LISTE_ATTENTE')
  await ok('notification « LISTE D\'ATTENTE » : famille, secrétariat, administration, direction', async () => {
    const q = async (id) => (await db.query(`select corps from notifications where profile_id = '${id}' and titre = 'LISTE D''ATTENTE'`)).rows
    const [fam, sec, adm, dir] = [await q(R.famH), await q(U.sec), await q(U.admin), await q(R.dir)]
    return fam.length === 1 && sec.length === 1 && adm.length === 1 && dir.length === 1
      && fam[0].corps.includes('200,00 €') && sec[0].corps.includes('200,00 €') && !dir[0].corps.includes('€')
  })
  await ok('montant visible : famille et secrétariat', async () =>
    (await liste(R.famH)).find((d) => d.student_id === SH).montant_impaye === 200 && (await liste(U.sec)).find((d) => d.student_id === SH).montant_impaye === 200)
  await ok('montant masqué pour la direction (motif visible)', async () => {
    const d = (await liste(R.dir)).find((x) => x.student_id === SH); return d.montant_impaye === null && d.motif_attente.startsWith('Impayé')
  })
  await ok('la direction ne lit pas la table des montants', async () => n(await as(R.dir, 'select * from demandes_inscription_impaye')) === 0)
  await ok('une famille ne voit que ses demandes', async () => (await liste(R.famG)).every((d) => d.family_id === FG) && (await liste(R.famG)).length === 3)
  await refuse('la direction ne lève pas la liste d\'attente', async () => {
    const id = (await liste(U.sec)).find((d) => d.student_id === SH).id; await as(R.dir, `select decider_inscription('${id}', true)`)
  })
  await ok('le secrétariat valide le nouvel enfant : élève créé', async () => {
    const id = (await liste(U.sec)).find((d) => d.type === 'NOUVELLE').id
    await as(U.sec, `select decider_inscription('${id}', true)`)
    return n(await db.query(`select * from students where family_id = '${FG}' and prenom = 'Gael'`)) === 1
  })
  await ok('le secrétariat affecte le nouvel élève à une classe', async () => {
    const id = (await liste(U.sec)).find((d) => d.type === 'NOUVELLE').id
    await as(U.sec, `select affecter_inscription('${id}', '${C.c1}')`)
    return (await liste(U.sec)).find((d) => d.id === id).classe_affectee !== null
  })
  await refuse('le secrétariat ne décide pas le passage de classe d\'un réinscrit', async () => {
    const id = (await liste(U.sec)).find((d) => d.student_id === SG).id; await as(U.sec, `select affecter_inscription('${id}', '${C.c2}')`)
  })
  await ok('la direction décide le passage de classe', async () => {
    const id = (await liste(R.dir)).find((d) => d.student_id === SG).id
    await as(R.dir, `select affecter_inscription('${id}', '${C.c2}')`); return true
  })
  await refuse('pas de bascule tant qu\'un validé n\'a pas de classe', async () => {
    const id = (await liste(U.sec)).find((d) => d.student_id === SH).id
    await as(U.sec, `select decider_inscription('${id}', true)`)
    await as(U.admin, `select basculer_annee($1)`, [cible])
  })
  await ok('date limite dépassée : la famille est bloquée, le secrétariat non', async () => {
    await as(U.admin, `select fixer_date_limite($1, current_date - 1)`, [cible])
    let bloque = false
    try { await demander(R.famH, FH, SH, false) } catch { bloque = true }
    return bloque && (await demander(U.sec, FH, SH, false)).statut === 'NON_REINSCRIT'
  })
  await ok('inscription HelloAsso : nouvelle famille, fiche créée à la validation', async () => {
    const k = (await db.query(`select inscription_helloasso('HA-1', '{"nom_famille":"india","resp1_prenom":"ines","resp1_tel":"0655555555","email":"india@example.org","notice":"true"}'::jsonb,
      '[{"nom":"india","prenom":"ilyes"},{"nom":"india","prenom":"imane"}]'::jsonb) k`)).rows[0].k
    const again = (await db.query(`select inscription_helloasso('HA-1', '{"nom_famille":"india"}'::jsonb, '[{"nom":"india","prenom":"ilyes"}]'::jsonb) k`)).rows[0].k
    const ids = (await liste(U.sec)).filter((d) => d.source === 'HELLOASSO').map((d) => d.id)
    for (const id of ids) await as(U.sec, `select decider_inscription('${id}', true)`)
    return k === 2 && again === 0 && n(await db.query(`select * from families where nom_famille = 'INDIA'`)) === 1
      && n(await db.query(`select s.* from students s join families f on f.id = s.family_id where f.nom_famille = 'INDIA'`)) === 2
      && n(await db.query(`select c.* from consentements_rgpd c join families f on f.id = c.family_id where f.nom_famille = 'INDIA' and c.mode = 'HELLOASSO'`)) === 1
  })
  await refuse('une famille n\'appelle pas inscription_helloasso', () => as(R.famG, `select inscription_helloasso('X', '{}'::jsonb, '[]'::jsonb)`))
  await ok('bascule : classes reconduites, élèves affectés, non-réinscrits archivés', async () => {
    for (const d of (await liste(U.sec)).filter((x) => x.statut === 'VALIDEE' && !x.class_id)) await as(U.admin, `select affecter_inscription('${d.id}', '${C.c1}')`)
    const r = (await as(U.admin, `select basculer_annee($1) r`, [cible])).rows[0].r
    const p = (await db.query('select annee_courante a from parametres')).rows[0].a
    const ghali = (await db.query(`select c.nom_classe from class_students cs join classes c on c.id = cs.class_id where cs.student_id = '${SG}' and c.annee_scolaire = '${cible}'`)).rows
    const gaya = (await db.query(`select statut from students where id = '${SG2}'`)).rows[0].statut
    const ref = (await db.query(`select nom_classe from classes where id = '${C.c2}'`)).rows[0].nom_classe
    // remet l'année d'origine pour ne pas perturber d'autres tests
    await db.query(`update parametres set annee_courante = '${annee}'`)
    return p === cible && r.classes > 0 && ghali.length === 1 && ghali[0].nom_classe === ref && gaya === 'ARCHIVE'
  })
}
// ---------- Migration 45 : marque blanche ----------
{
  await ok('structure_publique lisible sans compte, sans IBAN', async () => {
    await db.query(`update parametres set iban = 'FR76XXXX', nom_etablissement = 'Madrassa Test'`)
    await db.query(`set role anon`)
    try {
      const s = (await db.query(`select structure_publique() s`)).rows[0].s
      return s.nom === 'Madrassa Test' && !JSON.stringify(s).includes('FR76')
    } finally { await db.query(`reset role`) }
  })
  await ok('l\'administrateur règle la structure', async () => {
    await as(U.admin, `select modifier_structure($1::jsonb)`, [JSON.stringify({ nom_association: 'Asso test', adresse: '1 rue X', email_contact: ' Contact@Exemple.org ', reglement_images: ['https://x/1.webp', 'https://x/2.webp'] })])
    const p = (await db.query(`select * from parametres`)).rows[0]
    return p.nom_association === 'Asso test' && p.email_contact === 'contact@exemple.org' && p.reglement_images.length === 2 && p.nom_etablissement === 'Madrassa Test'
  })
  await refuse('le secrétariat ne règle pas la structure', () => as(U.sec, `select modifier_structure('{"adresse":"y"}'::jsonb)`))
  await refuse('un professeur ne règle pas la structure', () => as(U.prof, `select modifier_structure('{"adresse":"y"}'::jsonb)`))
  await ok('suggestion : e-mail à l\'admin contact, sinon à tous les admins', async () => {
    await db.query(`update profiles set email = 'autre@exemple.org' where id = '${U.admin}'`)
    await db.query(`delete from notifications`)
    await as(U.prof, `select envoyer_suggestion('BUG', 'Un bug de test')`)
    const tous = n(await db.query(`select * from notifications where profile_id = '${U.admin}'`))
    await db.query(`update profiles set email = 'contact@exemple.org' where id = '${U.admin}'`)
    await db.query(`delete from notifications`)
    await as(U.prof, `select envoyer_suggestion('AMELIORATION', 'Une idée de test')`)
    return tous === 1 && n(await db.query(`select * from notifications where profile_id = '${U.admin}'`)) === 1
  })
  await ok('encaisseurs réglés par l\'admin (lignes vides retirées)', async () => {
    await as(U.admin, `select modifier_structure($1::jsonb)`, [JSON.stringify({ encaisseurs: [' TRESORIER Test ', '', 'CAISSE Autre'] })])
    const e = (await db.query(`select encaisseurs from parametres`)).rows[0].encaisseurs
    return e.length === 2 && e[0] === 'TRESORIER Test'
  })
  await ok('partage des suggestions : désactivable par l\'admin', async () => {
    await as(U.admin, `select modifier_structure('{"partager_suggestions": false}'::jsonb)`)
    const off = (await db.query(`select partager_suggestions from parametres`)).rows[0].partager_suggestions
    await as(U.admin, `select modifier_structure('{"partager_suggestions": true}'::jsonb)`)
    return off === false
  })
  await ok('suggestion d\'une autre école : rangée sans auteur, e-mail à l\'admin', async () => {
    await db.query(`delete from notifications`)
    await db.query(`select recevoir_suggestion_externe('École Exemple', 'BUG', 'Bug venu d''ailleurs')`)
    const s = (await db.query(`select * from suggestions where auteur_id is null order by cree_le desc limit 1`)).rows[0]
    return s.texte === '[École Exemple] Bug venu d\'ailleurs' && n(await db.query(`select * from notifications where profile_id = '${U.admin}'`)) === 1
  })
  await refuse('recevoir_suggestion_externe interdit aux comptes connectés', () => as(U.prof, `select recevoir_suggestion_externe('X', 'BUG', 'abcdef')`))
  await ok('premier administrateur : refusé dès qu\'un admin existe', async () => {
    try { await db.query(`select installer_premier_admin('x@exemple.org')`) } catch { return true }
    return false
  })
  await refuse('installer_premier_admin interdit aux comptes connectés', () => as(U.admin, `select installer_premier_admin('x@exemple.org')`))
}
console.log('\nPayPal et validation des paiements en ligne (migration 48)')
{
  const PL = '40000000-0000-0000-0000-0000000000f1'
  await db.query(`insert into paiements_en_ligne (id, family_id, annee_scolaire, montant_cents, fournisseur, paypal_order_id) values ('${PL}', '${F.A}', '2026-2027', 3000, 'PAYPAL', 'ORDRE-1')`)
  await refuse('PayPal : montant différent refusé', () => db.query(`select enregistrer_paiement_paypal('${PL}', 'ORDRE-1', 'CAPT-1', 2999, now())`))
  await refuse('PayPal : commande d\'un autre paiement refusée', () => db.query(`select enregistrer_paiement_paypal('${PL}', 'ORDRE-X', 'CAPT-1', 3000, now())`))
  await ok('PayPal : paiement enregistré, à valider, reçu généré', async () => {
    await db.query(`select enregistrer_paiement_paypal('${PL}', 'ORDRE-1', 'CAPT-1', 3000, now())`)
    const p = (await db.query(`select * from payments where paypal_capture_id = 'CAPT-1'`)).rows
    const e = (await db.query(`select statut from paiements_en_ligne where id = '${PL}'`)).rows[0]
    return p.length === 1 && p[0].mode_paiement === 'PAYPAL' && p[0].a_valider === true && /^R2026-/.test(p[0].reference_recu) && e.statut === 'PAYE'
  })
  await ok('PayPal : capture rejouée → un seul paiement (idempotence)', async () => {
    await db.query(`select enregistrer_paiement_paypal('${PL}', 'ORDRE-1', 'CAPT-1', 3000, now())`)
    return n(await db.query(`select * from payments where paypal_capture_id = 'CAPT-1'`)) === 1
  })
  await refuse('PayPal : une famille ne peut pas déclarer un paiement', () => as(U.famA, `select enregistrer_paiement_paypal('${PL}', 'ORDRE-1', 'CAPT-2', 3000, now())`))
  await refuse('PayPal : le secrétariat ne peut pas saisir un paiement en mode PAYPAL', () =>
    as(U.sec, `insert into payments (family_id, annee_scolaire, montant, mode_paiement, encaisse_par_nom) values ('${F.A}','2026-2027',10,'PAYPAL','x')`))
  await ok('HelloAsso (confirmation automatique) : aussi à valider', async () =>
    (await db.query(`select a_valider from payments where helloasso_payment_id = 555001`)).rows[0].a_valider === true)
  await ok('HelloAsso lien fixe rattaché par le secrétariat : déjà validé', async () =>
    (await db.query(`select a_valider, valide_par from payments where commentaire like 'HelloAsso (lien fixe)%' limit 1`)).rows.every((r) => r.a_valider === false && r.valide_par !== null))
  await ok('paiement en espèces : jamais « à valider »', async () =>
    n(await db.query(`select 1 from payments where a_valider and mode_paiement::text not in ('HELLOASSO', 'PAYPAL')`)) === 0)
  const pid = (await db.query(`select id from payments where paypal_capture_id = 'CAPT-1'`)).rows[0].id
  await refuse('validation interdite à une famille', () => as(U.famA, `select valider_paiement_en_ligne('${pid}')`))
  await refuse('validation interdite à un professeur', () => as(U.prof, `select valider_paiement_en_ligne('${pid}')`))
  await refuse('validation par UPDATE direct impossible', async () => {
    const r = await as(U.sec, `update payments set a_valider = false where id = '${pid}'`)
    if (r.affectedRows === 0) throw new Error('sans effet')
  })
  await ok('le secrétariat valide : nom et date enregistrés, journal', async () => {
    await as(U.sec, `select valider_paiement_en_ligne('${pid}')`)
    const p = (await db.query(`select * from payments where id = '${pid}'`)).rows[0]
    const j = n(await db.query(`select * from audit_log where action = 'PAIEMENT_EN_LIGNE_VALIDE' and cible_id = '${pid}'`))
    return p.a_valider === false && p.valide_par === U.sec && p.valide_par_nom === 'Sec' && p.valide_le !== null && j === 1
  })
  await refuse('paiement PayPal : montant non modifiable', async () => {
    await db.query(`select set_config('madrassa.paiement_op', 'modif', false)`)
    try { await db.query(`update payments set montant = 1 where id = '${pid}'`) } finally { await db.query(`select set_config('madrassa.paiement_op', '', false)`) }
  })
  await ok('réglages : PayPal activable, HelloAsso désactivable par l\'admin', async () => {
    await as(U.admin, `select modifier_structure('{"paiement_paypal": true, "paiement_helloasso": false}'::jsonb)`)
    const r = (await db.query(`select paiement_paypal, paiement_helloasso from parametres`)).rows[0]
    return r.paiement_paypal === true && r.paiement_helloasso === false
  })
  await refuse('réglages paiement interdits au secrétariat', () => as(U.sec, `select modifier_structure('{"paiement_paypal": false}'::jsonb)`))
}
{
  console.log('\nSuggestions externes par e-mail (migration 49)')
  await refuse('compteur interdit aux comptes connectés', () => as(U.admin, `select noter_suggestion_externe()`))
  await ok('compteur : 30 par heure puis refus, sans texte enregistré', async () => {
    await db.query(`delete from suggestions_externes_recues`)
    const avant = n(await db.query(`select 1 from suggestions`))
    for (let i = 0; i < 30; i++) await db.query(`select noter_suggestion_externe()`)
    let refuseOk = false
    try { await db.query(`select noter_suggestion_externe()`) } catch { refuseOk = true }
    return refuseOk && n(await db.query(`select 1 from suggestions`)) === avant
  })
}
console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTous les tests passent.')
process.exit(echecs ? 1 : 0)
