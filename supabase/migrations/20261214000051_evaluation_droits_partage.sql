-- Madrassa — 51 (14/12/2026) : qui peut modifier une évaluation.
-- Avant : tout professeur de la classe pouvait changer les notes saisies par une collègue.
-- Désormais une évaluation (ses notes, son barème, son coefficient, son intitulé…) n'est modifiable que par :
--   • le professeur qui l'a créée ;
--   • les collègues qu'elle a autorisés (grades.co_editeurs, réglé par partager_evaluation) ;
--   • la direction (directeur, adjoints = « mêmes droits que le directeur », compte de l'école) et l'administrateur.
-- Les autres professeurs la voient en lecture seule.
-- La suppression reste réservée à la créatrice, à la direction et à l'administrateur.

alter table public.grades add column if not exists co_editeurs uuid[] not null default '{}';

-- Une évaluation = ses lignes de même classe, date, matière et intitulé. Créatrice = auteur de la 1re ligne :
-- toutes les lignes portent désormais ce même créateur (les anciennes évaluations saisies à plusieurs aussi).
with premiers as (
  select distinct on (class_id, date, matiere, intitule) class_id, date, matiere, intitule, cree_par
    from grades order by class_id, date, matiere, intitule, created_at, id
)
update grades g set cree_par = p.cree_par
  from premiers p
 where g.class_id = p.class_id and g.date = p.date and g.matiere = p.matiere
   and g.intitule is not distinct from p.intitule and g.cree_par is distinct from p.cree_par;

create or replace function public.droits_direction_notes() returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or a_droits_direction() or est_compte_ecole()
$$;

create or replace function public.peut_modifier_evaluation(p_cree_par uuid, p_co_editeurs uuid[]) returns boolean
language sql stable security definer set search_path = public as $$
  select droits_direction_notes() or p_cree_par = app_uid() or app_uid() = any(coalesce(p_co_editeurs, '{}'))
$$;

grant execute on function public.droits_direction_notes() to authenticated;
grant execute on function public.peut_modifier_evaluation(uuid, uuid[]) to authenticated;

-- Modification d'une note : seulement si on a la main sur l'évaluation
drop policy if exists grades_update on public.grades;
create policy grades_update on public.grades for update to authenticated
  using ((select can_write()) and ((select is_admin()) or in_my_class(class_id, student_id)) and peut_modifier_evaluation(cree_par, co_editeurs))
  with check ((select can_write()) and ((select is_admin()) or in_my_class(class_id, student_id)) and peut_modifier_evaluation(cree_par, co_editeurs));

-- Ligne ajoutée à une évaluation existante (élève arrivé ensuite…) : il faut avoir la main sur l'évaluation ;
-- la ligne reprend le créateur, les collègues autorisés, le barème, le coefficient et le type de l'évaluation.
-- Les collègues autorisés ne changent qu'avec partager_evaluation.
create or replace function public.trg_grades_evaluation_droits() returns trigger
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if tg_op = 'INSERT' then
    select cree_par, co_editeurs, bareme, coefficient, type_eval into v from grades
     where class_id = new.class_id and date = new.date and matiere = new.matiere and intitule is not distinct from new.intitule
     order by created_at, id limit 1;
    if found then
      if auth.uid() is not null and not peut_modifier_evaluation(v.cree_par, v.co_editeurs) then
        raise exception 'Cette évaluation a été créée par une collègue : vous ne pouvez pas la modifier.';
      end if;
      new.cree_par := v.cree_par; new.co_editeurs := v.co_editeurs;
      new.bareme := v.bareme; new.coefficient := v.coefficient; new.type_eval := v.type_eval;
    else
      new.co_editeurs := '{}';
    end if;
  elsif new.co_editeurs is distinct from old.co_editeurs and coalesce(current_setting('madrassa.partage_evaluation', true), '') <> 'on' then
    new.co_editeurs := old.co_editeurs;
  end if;
  return new;
end $$;
drop trigger if exists grades_evaluation_droits on public.grades;
-- (s'exécute après grades_cree_par, ordre alphabétique des déclencheurs)
create trigger grades_evaluation_droits before insert or update on public.grades
  for each row execute function public.trg_grades_evaluation_droits();

-- Collègues autorisés à modifier une évaluation : choisis par la créatrice (ou la direction / l'admin).
create or replace function public.partager_evaluation(p_class uuid, p_date date, p_matiere text, p_intitule text, p_profs uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare v_createur uuid; v_profs uuid[]; n int;
begin
  if not can_write() then raise exception 'Accès refusé.'; end if;
  select cree_par into v_createur from grades
   where class_id = p_class and date = p_date and matiere = p_matiere and intitule is not distinct from p_intitule
   order by created_at, id limit 1;
  if not found then raise exception 'Évaluation introuvable.'; end if;
  if not droits_direction_notes() and v_createur is distinct from auth.uid() then
    raise exception 'Seul le professeur qui a créé cette évaluation choisit qui peut la modifier.';
  end if;
  select coalesce(array_agg(distinct p.id), '{}') into v_profs from profiles p
   where p.id = any(coalesce(p_profs, '{}')) and p.actif and p.role = 'professeur' and p.id is distinct from v_createur;
  perform set_config('madrassa.partage_evaluation', 'on', true);
  update grades set co_editeurs = v_profs
   where class_id = p_class and date = p_date and matiere = p_matiere and intitule is not distinct from p_intitule;
  get diagnostics n = row_count;
  perform set_config('madrassa.partage_evaluation', 'off', true);
  insert into audit_log (acteur_id, action, cible, cible_id, details)
  values (auth.uid(), 'EVALUATION_PARTAGEE', 'classes', p_class,
          jsonb_build_object('date', p_date, 'matiere', p_matiere, 'intitule', p_intitule, 'profs', v_profs));
  return n;
end $$;
revoke execute on function public.partager_evaluation(uuid, date, text, text, uuid[]) from public, anon;
grant execute on function public.partager_evaluation(uuid, date, text, text, uuid[]) to authenticated;

-- Noms des collègues (pour choisir qui autoriser et afficher l'auteur d'une évaluation) : professeurs et personnel.
create or replace function public.collegues_professeurs() returns table (id uuid, nom text, prenom text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nom, p.prenom from profiles p
   where p.actif and p.role = 'professeur' and not p.compte_ecole and (is_staff() or est_professeur())
   order by p.nom, p.prenom
$$;
revoke execute on function public.collegues_professeurs() from public, anon;
grant execute on function public.collegues_professeurs() to authenticated;

-- Modifier une évaluation (migration 50) : créatrice, collègues autorisés, direction, admin.
create or replace function public.modifier_evaluation(
  p_class uuid, p_date date, p_matiere text, p_intitule text,
  p_nouvel_intitule text, p_nouvelle_matiere text, p_nouvelle_date date,
  p_bareme numeric default null, p_coefficient numeric default null, p_type text default null
) returns int
language plpgsql security definer set search_path = public as $$
declare n int; v_avant record;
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
  select cree_par, co_editeurs, bareme, coefficient, type_eval into v_avant from grades
   where class_id = p_class and date = p_date and matiere = p_matiere and intitule is not distinct from p_intitule
   order by created_at, id limit 1;
  if not found then raise exception 'Évaluation introuvable.'; end if;
  if not peut_modifier_evaluation(v_avant.cree_par, v_avant.co_editeurs) then
    raise exception 'Seuls le professeur qui a créé cette évaluation, les collègues qu''il a autorisés et la direction peuvent la modifier.';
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

-- Supprimer une évaluation : créatrice, direction, admin (pas les collègues autorisés).
create or replace function public.supprimer_evaluation(p_class uuid, p_date date, p_matiere text, p_intitule text) returns int
language plpgsql security definer set search_path = public as $$
declare v_createur uuid; n int;
begin
  if not can_write() then raise exception 'Accès refusé.'; end if;
  select cree_par into v_createur from grades
   where class_id = p_class and date = p_date and matiere = p_matiere and intitule is not distinct from p_intitule
   order by created_at, id limit 1;
  if not found then raise exception 'Évaluation introuvable.'; end if;
  if not droits_direction_notes() and v_createur is distinct from auth.uid() then
    raise exception 'Seuls le professeur qui a créé cette évaluation et la direction peuvent la supprimer.';
  end if;
  delete from grades where class_id = p_class and date = p_date and matiere = p_matiere and intitule is not distinct from p_intitule;
  get diagnostics n = row_count;
  insert into audit_log (acteur_id, action, cible, cible_id, details)
  values (auth.uid(), 'EVALUATION_SUPPRIMEE', 'classes', p_class,
          jsonb_build_object('date', p_date, 'matiere', p_matiere, 'intitule', p_intitule, 'lignes', n));
  return n;
end $$;
