-- Madrassa — 50 (14/12/2026) : bulletins d'après les modèles papier.
--   1. grades.type_eval : « CONTROLE » (contrôle continu, par défaut) ou « EXAMEN » — colonnes du bulletin.
--   2. modifier_evaluation : en plus de l'intitulé, de la matière et de la date, change le barème, le coefficient
--      et le type d'une évaluation déjà créée. Les notes sont conservées telles quelles ; un barème plus petit
--      qu'une note déjà saisie est refusé. Mêmes droits qu'avant : le créateur de l'évaluation, ou l'admin.
--   3. bulletins.periode : ANNEE, S1-S2, T1-T3 ou M01-M12.
--   4. parametres.nom_arabe (en-tête des bulletins).

alter table public.grades add column if not exists type_eval text not null default 'CONTROLE'
  check (type_eval in ('CONTROLE', 'EXAMEN'));

drop function if exists public.modifier_evaluation(uuid, date, text, text, text, text, date);
create or replace function public.modifier_evaluation(
  p_class uuid, p_date date, p_matiere text, p_intitule text,
  p_nouvel_intitule text, p_nouvelle_matiere text, p_nouvelle_date date,
  p_bareme numeric default null, p_coefficient numeric default null, p_type text default null
) returns int
language plpgsql security definer set search_path = public as $$
declare v_createur uuid; n int; v_avant record;
  v_int text := nullif(trim(coalesce(p_nouvel_intitule, '')), '');
  v_mat text := trim(coalesce(p_nouvelle_matiere, ''));
begin
  if not can_write() then raise exception 'Accès refusé.'; end if;
  if length(v_mat) not between 1 and 80 then raise exception 'Matière invalide.'; end if;
  if v_int is not null and length(v_int) > 120 then raise exception 'Intitulé trop long.'; end if;
  if p_nouvelle_date is null or p_nouvelle_date > current_date + 1 then raise exception 'Date invalide.'; end if;
  if p_bareme is not null and (p_bareme <= 0 or p_bareme > 100) then raise exception 'Barème invalide (entre 0 et 100).'; end if;
  if p_coefficient is not null and (p_coefficient <= 0 or p_coefficient > 10) then raise exception 'Coefficient invalide (entre 0 et 10).'; end if;
  if p_type is not null and p_type not in ('CONTROLE', 'EXAMEN') then raise exception 'Type d''évaluation invalide.'; end if;
  select cree_par, bareme, coefficient, type_eval into v_avant from grades
   where class_id = p_class and date = p_date and matiere = p_matiere and intitule is not distinct from p_intitule
   order by created_at, id limit 1;
  if not found then raise exception 'Évaluation introuvable.'; end if;
  v_createur := v_avant.cree_par;
  if real_role() <> 'admin' and v_createur is distinct from auth.uid() then
    raise exception 'Seul le professeur qui a créé cette évaluation peut la modifier.';
  end if;
  if (p_nouvelle_date, v_mat, v_int) is distinct from (p_date, p_matiere, p_intitule)
     and exists (select 1 from grades where class_id = p_class and date = p_nouvelle_date and matiere = v_mat
                 and intitule is not distinct from v_int) then
    raise exception 'Une autre évaluation porte déjà ce nom, cette matière et cette date dans la classe.';
  end if;
  if p_bareme is not null and exists (select 1 from grades where class_id = p_class and date = p_date and matiere = p_matiere
                 and intitule is not distinct from p_intitule and note > p_bareme) then
    raise exception 'Une note déjà saisie dépasse le nouveau barème (/%) : corrigez-la d''abord.', p_bareme;
  end if;
  update grades set intitule = v_int, matiere = v_mat, date = p_nouvelle_date,
         bareme = coalesce(p_bareme, bareme), coefficient = coalesce(p_coefficient, coefficient), type_eval = coalesce(p_type, type_eval)
   where class_id = p_class and date = p_date and matiere = p_matiere and intitule is not distinct from p_intitule;
  get diagnostics n = row_count;
  insert into audit_log (acteur_id, action, cible, cible_id, details)
  values (auth.uid(), 'EVALUATION_MODIFIEE', 'classes', p_class,
          jsonb_build_object('avant', jsonb_build_object('date', p_date, 'matiere', p_matiere, 'intitule', p_intitule,
                                                         'bareme', v_avant.bareme, 'coefficient', v_avant.coefficient, 'type', v_avant.type_eval),
                             'apres', jsonb_build_object('date', p_nouvelle_date, 'matiere', v_mat, 'intitule', v_int,
                                                         'bareme', coalesce(p_bareme, v_avant.bareme), 'coefficient', coalesce(p_coefficient, v_avant.coefficient),
                                                         'type', coalesce(p_type, v_avant.type_eval)), 'lignes', n));
  return n;
end $$;
revoke execute on function public.modifier_evaluation(uuid, date, text, text, text, text, date, numeric, numeric, text) from public, anon;
grant execute on function public.modifier_evaluation(uuid, date, text, text, text, text, date, numeric, numeric, text) to authenticated;


-- 3. Périodes des bulletins : année, semestres, trimestres ou mois (au choix).
alter table public.bulletins drop constraint if exists bulletins_periode_check;
alter table public.bulletins add constraint bulletins_periode_check
  check (periode ~ '^(ANNEE|T[1-3]|S[12]|M(0[1-9]|1[0-2]))$');

-- 4. Nom de la structure en arabe, en tête des bulletins (vide = « مدرسة »). Réglé dans Administration → Structure.
alter table public.parametres add column if not exists nom_arabe text check (nom_arabe is null or length(nom_arabe) <= 80);

create or replace function public.modifier_structure(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_admin() and can_write()) then raise exception 'Accès refusé'; end if;
  update parametres set
    nom_etablissement = coalesce(nullif(trim(p->>'nom_etablissement'), ''), nom_etablissement),
    nom_association   = case when p ? 'nom_association'   then nullif(trim(p->>'nom_association'), '')   else nom_association end,
    nom_arabe         = case when p ? 'nom_arabe'         then nullif(trim(p->>'nom_arabe'), '')         else nom_arabe end,
    adresse           = case when p ? 'adresse'           then nullif(trim(p->>'adresse'), '')           else adresse end,
    telephone_contact = case when p ? 'telephone_contact' then nullif(trim(p->>'telephone_contact'), '') else telephone_contact end,
    email_contact     = case when p ? 'email_contact'     then nullif(lower(trim(p->>'email_contact')), '') else email_contact end,
    iban              = case when p ? 'iban'              then nullif(trim(p->>'iban'), '')              else iban end,
    lien_paiement     = case when p ? 'lien_paiement'     then nullif(trim(p->>'lien_paiement'), '')     else lien_paiement end,
    logo_url          = case when p ? 'logo_url'          then nullif(p->>'logo_url', '')                else logo_url end,
    logo2_url         = case when p ? 'logo2_url'         then nullif(p->>'logo2_url', '')               else logo2_url end,
    reglement_pdf_url = case when p ? 'reglement_pdf_url' then nullif(p->>'reglement_pdf_url', '')       else reglement_pdf_url end,
    reglement_images  = case when p ? 'reglement_images'
                             then coalesce((select array_agg(x) from jsonb_array_elements_text(p->'reglement_images') x), '{}')
                             else reglement_images end,
    partager_suggestions = case when p ? 'partager_suggestions' then coalesce((p->>'partager_suggestions')::boolean, true) else partager_suggestions end,
    paiement_helloasso = case when p ? 'paiement_helloasso' then coalesce((p->>'paiement_helloasso')::boolean, false) else paiement_helloasso end,
    paiement_paypal    = case when p ? 'paiement_paypal'    then coalesce((p->>'paiement_paypal')::boolean, false)    else paiement_paypal end,
    encaisseurs       = case when p ? 'encaisseurs'
                             then coalesce((select array_agg(trim(x)) from jsonb_array_elements_text(p->'encaisseurs') x where trim(x) <> ''), '{}')
                             else encaisseurs end
  where id = 1;
end $$;
revoke all on function public.modifier_structure(jsonb) from public, anon;
grant execute on function public.modifier_structure(jsonb) to authenticated;
