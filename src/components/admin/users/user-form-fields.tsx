import { useId, type ReactNode } from 'react';
import { getInstitutionLabels } from '@/data/institution-profile';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const userInputClass = `${uiSurfaces.input} min-h-11 w-full min-w-0 px-3 py-2`;
export const userButtonClass = `${uiSurfaces.button} min-h-11`;
export const userPrimaryClass = `${uiSurfaces.buttonPrimary} min-h-11`;

export function UserField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={`block min-w-0 space-y-1.5 text-sm ${uiSurfaces.textSecondary}`}>
      <span className="block">{label}</span>
      {children}
    </label>
  );
}

export const emptyInstitution = {
  institutionType: '', institutionName: '', institutionUnit: '', institutionDepartment: '',
  institutionFacility: '', piLab: '', affiliatedLab: '',
};

export type InstitutionDraft = typeof emptyInstitution;

export function InstitutionFields({ value, onChange }: {
  value: InstitutionDraft;
  onChange: (field: keyof InstitutionDraft, value: string) => void;
}) {
  const typeSuggestions = useId();
  const { name, unit, department, facility } = getInstitutionLabels(value.institutionType);
  const fields = [
    ['institutionName', '机构名称', name], ['institutionUnit', '组织单元', unit],
    ['institutionDepartment', '部门或学系', department], ['institutionFacility', '具体单元', facility],
    ['piLab', 'PI 实验室', undefined], ['affiliatedLab', '依托实验室', undefined],
  ] as const;
  return (
    <>
      <UserField label="机构类型">
        <input list={typeSuggestions} value={value.institutionType} onChange={event => onChange('institutionType', event.target.value)} className={userInputClass} />
      </UserField>
      <datalist id={typeSuggestions}>
        {['高校', '医院', '科研院所', '其他'].map(type => <option key={type} value={type} />)}
      </datalist>
      {fields.map(([key, label, placeholder]) => (
        <UserField key={key} label={label}>
          <input value={value[key]} onChange={event => onChange(key, event.target.value)} placeholder={placeholder} className={userInputClass} />
        </UserField>
      ))}
    </>
  );
}
