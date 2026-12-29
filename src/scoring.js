function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;

  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;

  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

// null distinguishes a missing or malformed reading from a valid zero score.
export function bloodPressureScore(value) {
  if (typeof value !== 'string') return null;

  const parts = value.split('/');
  if (parts.length !== 2) return null;

  const [systolic, diastolic] = parts.map(parseNumber);
  if (systolic === null || diastolic === null) return null;

  // Check the higher stage first because either reading can determine it.
  if (systolic >= 140 || diastolic >= 90) return 3;
  if (systolic >= 130 || diastolic >= 80) return 2;
  if (systolic >= 120) return 1;
  return 0;
}

export function temperatureScore(value) {
  const temperature = parseNumber(value);
  if (temperature === null) return null;
  if (temperature >= 101) return 2;
  if (temperature >= 99.6) return 1;
  return 0;
}

export function ageScore(value) {
  const age = parseNumber(value);
  if (age === null) return null;
  if (age > 65) return 2;
  if (age >= 40) return 1;
  return 0;
}

export function assessPatient(patient) {
  const id = patient?.patient_id ?? patient?.patientId ?? patient?.id;
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error('Patient record has no usable ID');
  }

  const bp = bloodPressureScore(patient.blood_pressure ?? patient.bloodPressure);
  const temperature = temperatureScore(patient.temperature);
  const age = ageScore(patient.age);

  return {
    id: id.trim(),
    total: (bp ?? 0) + (temperature ?? 0) + (age ?? 0),
    fever: temperature !== null && temperature > 0,
    invalid: [bp, temperature, age].includes(null)
  };
}

export function createAlerts(patients) {
  const seen = new Set();
  const alerts = {
    high_risk_patients: [],
    fever_patients: [],
    data_quality_issues: []
  };

  for (const patient of patients) {
    const { id, total, fever, invalid } = assessPatient(patient);
    if (seen.has(id)) throw new Error('Duplicate patient ID. Check the source pages.');
    seen.add(id);

    if (total >= 4) alerts.high_risk_patients.push(id);
    if (fever) alerts.fever_patients.push(id);
    if (invalid) alerts.data_quality_issues.push(id);
  }

  return alerts;
}
