import {buildDatedPeriods} from './rentGeneration';
test('a dated change truncates a fortnight then follows calendar months up to move-out',()=>{
  const rates = [
    {effective_from:'2027-01-05',frequency:'monthly'},
    {effective_from:'2026-09-01',effective_to:'2027-01-04',frequency:'fortnightly'}
  ];
  expect(buildDatedPeriods('2026-12-27','2027-03-01',rates,'2027-02-15')).toEqual([
    {start:'2026-12-27',end:'2027-01-04'},
    {start:'2027-01-05',end:'2027-01-31'},
    {start:'2027-02-01',end:'2027-02-15'}
  ]);
  expect(buildDatedPeriods('2027-02-16','2027-03-01',rates,'2027-02-15')).toEqual([]);
});
