import test from 'node:test';
import assert from 'node:assert/strict';
import {forecastVacancies} from '../client/proposals/guidance-analytics.mjs';

test('rolling evaluation uses only earlier weeks',()=>{
  const result=forecastVacancies(Array.from({length:12},(_,i)=>10+2*(i%2)));
  assert.deepEqual(result,{mae:1,baselineMae:2,holdouts:8,forecast:11,low:10,high:12});
});
test('withhold weak, empty and unstable forecasts',()=>{
  for(const counts of [Array(12).fill(0),Array(12).fill(10),Array.from({length:12},(_,i)=>i),
    Array.from({length:12},(_,i)=>100*(i%2))]){
    assert.equal(forecastVacancies(counts).forecast,null);
  }
});
test('reject incomplete or malformed series',()=>{
  for(const invalid of [Array(11).fill(1),Array(105).fill(1),Array(12),Array(12).fill(-1),Array(12).fill(1.5)]){
    assert.throws(()=>forecastVacancies(invalid));
  }
});
