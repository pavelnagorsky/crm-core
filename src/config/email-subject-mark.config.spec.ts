import { emailSubjectMark } from './email-subject-mark.config.js';

describe('emailSubjectMark', () => {
  it('leaves production unmarked', () => {
    expect(emailSubjectMark('https://klendo.by')).toBe('');
  });

  it('marks stage and local runs', () => {
    expect(emailSubjectMark('https://stage.klendo.by')).toBe('[stage] ');
    expect(emailSubjectMark('http://localhost:8083')).toBe('[local] ');
  });

  it('marks a missing or broken domain', () => {
    expect(emailSubjectMark('')).toBe('[test] ');
    expect(emailSubjectMark('klendo.by')).toBe('[test] ');
  });
});
