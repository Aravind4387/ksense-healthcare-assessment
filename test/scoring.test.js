import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bloodPressureScore, temperatureScore, ageScore, assessPatient, createAlerts
} from '../src/scoring.js';

const pressureCases = [
  ['119/79', 0], ['120/79', 1], ['129/79', 1], ['130/79', 2],
  ['139/79', 2], ['140/79', 3], ['119/80', 2], ['119/89', 2],
  ['119/90', 3], ['125/85', 2], ['135/95', 3], ['145/85', 3],
  [' 120 / 79 ', 1]
];

for (const [reading, score] of pressureCases) {
  test(`BP ${reading} scores ${score}`, () => {
    assert.equal(bloodPressureScore(reading), score);
  });
}

for (const [value, score] of [[99.5, 0], [99.6, 1], [100.9, 1], [101, 2], ['101.0', 2]]) {
  test(`Temperature ${value} scores ${score}`, () => {
    assert.equal(temperatureScore(value), score);
    assert.equal(assessPatient({ id: 'A', temperature: value }).fever, score > 0);
  });
}

for (const [value, score] of [[39, 0], [40, 1], [65, 1], [66, 2], [' 65 ', 1]]) {
  test(`Age ${value} scores ${score}`, () => {
    assert.equal(ageScore(value), score);
  });
}

const normal = { patient_id: 'A', blood_pressure: '119/79', temperature: 99.5, age: 39 };
const missing = [null, undefined, '', '   '];
const invalidValues = {
  blood_pressure: [...missing, '150', '150/', '/90', 'N/A', 'INVALID', '120/80/90', '120x/80'],
  temperature: [...missing, 'TEMP_ERROR', 'invalid', '99.6F', NaN, Infinity, true],
  age: [...missing, 'fifty-three', 'unknown', '40years', false]
};

for (const [field, values] of Object.entries(invalidValues)) {
  for (const value of values) {
    test(`Invalid ${field} (${String(value)}) contributes zero and flags the record`, () => {
      const patient = { ...normal, [field]: value };
      assert.deepEqual(assessPatient(patient), { id: 'A', total: 0, fever: false, invalid: true });
      assert.deepEqual(createAlerts([patient]).data_quality_issues, ['A']);
    });
  }
}

test('A valid zero score is different from three missing values', () => {
  assert.deepEqual(assessPatient(normal), { id: 'A', total: 0, fever: false, invalid: false });
  assert.deepEqual(assessPatient({ id: 'B' }), { id: 'B', total: 0, fever: false, invalid: true });
});

test('Score 4 qualifies, score 3 does not, and alerts can overlap', () => {
  const patients = [
    { ...normal, patient_id: 'A', blood_pressure: '140/80', age: 40 },
    { ...normal, patient_id: 'B', blood_pressure: '130/80', age: 40 },
    { patient_id: 'C', blood_pressure: 'INVALID', temperature: 101, age: 66 },
    { ...normal, patient_id: 'D', temperature: 99.6 },
    { patient_id: 'E', blood_pressure: '120/80', temperature: 'TEMP_ERROR', age: null }
  ];

  assert.deepEqual(patients.map(patient => assessPatient(patient).total), [4, 3, 4, 1, 2]);
  assert.deepEqual(createAlerts(patients), {
    high_risk_patients: ['A', 'C'],
    fever_patients: ['C', 'D'],
    data_quality_issues: ['C', 'E']
  });
});

test('A missing age does not discard valid BP and fever points', () => {
  const patient = { patientId: 'A', bloodPressure: '120/90', temperature: '99.6' };
  assert.deepEqual(assessPatient(patient), { id: 'A', total: 4, fever: true, invalid: true });
});

test('A missing temperature does not discard BP or age points', () => {
  const patient = { id: 'B', blood_pressure: '140/70', age: 65 };
  assert.deepEqual(assessPatient(patient), { id: 'B', total: 4, fever: false, invalid: true });
});

test('Stop on missing or duplicate patient IDs', () => {
  assert.throws(() => createAlerts([{ age: 40 }]), /ID/);
  assert.throws(() => createAlerts([normal, normal]), /Duplicate/);
});
