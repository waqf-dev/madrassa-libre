-- Madrassa — 50 (14/12/2026) : bulletins d'après les modèles papier.
--   1. grades.type_eval : « CONTROLE » (contrôle continu, par défaut) ou « EXAMEN » — colonnes du bulletin.
--   2. modifier_evaluation : en plus de l'intitulé, de la matière et de la date, change le barème, le coefficient
--      et le type d'une évaluation déjà créée. Les notes sont conservées telles quelles ; un barème plus petit
--      qu'une note déjà saisie est refusé. Mêmes droits qu'avant : le créateur de l'évaluation, ou l'admin.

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
