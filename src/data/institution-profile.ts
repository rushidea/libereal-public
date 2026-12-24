export const INSTITUTION_TYPE_PRESETS = ['高校', '医院', '科研院所', '企业'] as const;

export type InstitutionLabels = {
  name: string;
  unit: string;
  department: string;
  facility: string;
};

export type InstitutionFieldSpec = {
  label: string;
  placeholder: string;
  required: boolean;
  helperText?: string;
};

export type InstitutionFieldConfig = {
  name: InstitutionFieldSpec;
  unit: InstitutionFieldSpec;
  department: InstitutionFieldSpec;
  facility: InstitutionFieldSpec;
  piLab: InstitutionFieldSpec;
  affiliatedLab: InstitutionFieldSpec;
};

export type InstitutionProfileInput = {
  institutionType: string;
  institutionName: string;
  institutionUnit: string;
  department: string;
  institutionFacility: string;
  piLab: string;
  affiliatedLab?: string | null;
};

export function isEnterpriseInstitutionType(institutionType: string | null | undefined): boolean {
  return /企业|公司|生物科技|医药|药企|研发中心|CRO|CDMO/i.test(institutionType?.trim() ?? '');
}

export function getInstitutionLabels(institutionType: string | null | undefined): InstitutionLabels {
  const type = institutionType?.trim() ?? '';

  if (/医院|医疗|诊所|卫生/.test(type)) {
    return { name: '医院', unit: '院区', department: '科室', facility: '病区、实验室或研究中心' };
  }

  if (/科研|研究所|研究院|科学院/.test(type)) {
    return { name: '科研院所', unit: '研究所或中心', department: '部门', facility: '课题组或实验室' };
  }

  if (/高校|学校|大学|学院/.test(type)) {
    return { name: '学校', unit: '学院', department: '学系或部门', facility: '楼号' };
  }

  if (isEnterpriseInstitutionType(type)) {
    return { name: '企业 / 公司名称', unit: '研发中心或事业部', department: '部门', facility: '园区或办公楼' };
  }

  return { name: '机构', unit: '组织单元', department: '部门', facility: '具体单元' };
}

export function getInstitutionFieldConfig(institutionType: string | null | undefined): InstitutionFieldConfig {
  const type = institutionType?.trim() ?? '';

  if (/高校|学校|大学|学院/.test(type)) {
    return {
      name: { label: '学校', placeholder: '例如：南京医科大学', required: true },
      unit: { label: '学院', placeholder: '例如：基础医学院', required: true },
      department: { label: '学系或部门', placeholder: '例如：细胞生物学系', required: false },
      facility: { label: '楼号', placeholder: '例如：科技楼 A 座', required: false },
      piLab: {
        label: 'PI / 导师实验室',
        placeholder: '例如：张教授实验室',
        required: true,
        helperText: '请填写导师姓名及实验室名称，提交后如需变更请联系客服',
      },
      affiliatedLab: {
        label: '依托实验室',
        placeholder: '实际所在实验室名称',
        required: false,
        helperText: '如实际工作实验室与导师 PI 实验室不同，可在此补充',
      },
    };
  }

  if (/医院|医疗|诊所|卫生/.test(type)) {
    return {
      name: { label: '医院', placeholder: '例如：江苏省人民医院', required: true },
      unit: { label: '院区', placeholder: '例如：本部 / 新院区', required: false },
      department: { label: '科室', placeholder: '例如：肿瘤科 / 检验科', required: true },
      facility: { label: '病区、实验室或研究中心', placeholder: '例如：中心实验室 3 楼', required: false },
      piLab: {
        label: 'PI / 科室实验室或负责人',
        placeholder: '例如：李主任课题组 / 转化医学实验室',
        required: true,
        helperText: '请填写科室实验室名称或项目负责人，提交后如需变更请联系客服',
      },
      affiliatedLab: {
        label: '依托实验室',
        placeholder: '实际所在实验室或平台名称',
        required: false,
        helperText: '如与上述科室实验室不同，可在此补充',
      },
    };
  }

  if (/科研|研究所|研究院|科学院/.test(type)) {
    return {
      name: { label: '科研院所', placeholder: '例如：中国科学院上海生命科学研究院', required: true },
      unit: { label: '研究所或中心', placeholder: '例如：分子细胞科学卓越创新中心', required: true },
      department: { label: '部门', placeholder: '例如：科研处 / 技术平台', required: false },
      facility: { label: '课题组或实验室', placeholder: '例如：实验楼 B 座 / 成像平台', required: false },
      piLab: {
        label: 'PI / 课题组或实验室',
        placeholder: '例如：王研究员课题组',
        required: true,
        helperText: '请填写课题组长姓名或实验室名称，提交后如需变更请联系客服',
      },
      affiliatedLab: {
        label: '依托实验室',
        placeholder: '实际所在实验室或公共平台名称',
        required: false,
        helperText: '如与课题组不同，可在此补充',
      },
    };
  }

  if (isEnterpriseInstitutionType(type)) {
    return {
      name: { label: '企业 / 公司名称', placeholder: '例如：某生物科技有限公司', required: true },
      unit: { label: '研发中心或事业部', placeholder: '例如：创新药研发中心', required: false },
      department: { label: '部门', placeholder: '例如：抗体研发部 / 采购部', required: true },
      facility: { label: '园区或办公楼', placeholder: '例如：生物医药产业园 2 期', required: false },
      piLab: {
        label: '研发团队 / 实验室名称',
        placeholder: '例如：抗体发现一组 / 生物分析实验室',
        required: true,
        helperText: '请填写您所在的研发团队、项目组或实验室名称，提交后如需变更请联系客服',
      },
      affiliatedLab: {
        label: '合作 / 关联实验室',
        placeholder: '外部合作实验室或子公司名称',
        required: false,
        helperText: '如有委托研发、合作高校或关联实验室，可在此补充',
      },
    };
  }

  return {
    name: { label: '机构名称', placeholder: '请填写单位全称', required: true },
    unit: { label: '组织单元', placeholder: '例如：中心 / 院系 / 事业部', required: false },
    department: { label: '部门', placeholder: '例如：研发部 / 采购部', required: true },
    facility: { label: '具体单元', placeholder: '例如：楼栋 / 房间号', required: false },
    piLab: {
      label: '实验室 / 团队名称',
      placeholder: '请填写所在团队或实验室名称',
      required: true,
      helperText: '提交后如需变更请联系客服',
    },
    affiliatedLab: {
      label: '依托实验室',
      placeholder: '实际所在实验室名称',
      required: false,
      helperText: '如有其他依托或关联实验室，可在此补充',
    },
  };
}

export function getMissingRequiredInstitutionFields(profile: InstitutionProfileInput): string[] {
  const missing: string[] = [];
  if (!profile.institutionType.trim()) {
    missing.push('机构类型');
    return missing;
  }

  const config = getInstitutionFieldConfig(profile.institutionType);
  if (config.name.required && !profile.institutionName.trim()) missing.push(config.name.label);
  if (config.unit.required && !profile.institutionUnit.trim()) missing.push(config.unit.label);
  if (config.department.required && !profile.department.trim()) missing.push(config.department.label);
  if (config.facility.required && !profile.institutionFacility.trim()) missing.push(config.facility.label);
  if (config.piLab.required && !profile.piLab.trim()) missing.push(config.piLab.label);
  return missing;
}

export function isSchoolInstitutionType(institutionType: string | null | undefined): boolean {
  return /高校|学校|大学|学院/.test(institutionType?.trim() ?? '');
}

export function buildLegacyInstitution(profile: InstitutionProfileInput): string {
  return [
    profile.institutionName,
    profile.institutionUnit,
    profile.department,
    profile.institutionFacility,
    profile.piLab,
  ].map(value => value.trim()).filter(Boolean).join('-');
}

export function buildLegacySchoolFields(profile: InstitutionProfileInput): {
  school: string | null;
  college: string | null;
  major: string | null;
  building: string | null;
} {
  if (!isSchoolInstitutionType(profile.institutionType)) {
    return { school: null, college: null, major: null, building: null };
  }

  return {
    school: profile.institutionName.trim() || null,
    college: profile.institutionUnit.trim() || null,
    major: profile.department.trim() || null,
    building: profile.institutionFacility.trim() || null,
  };
}
