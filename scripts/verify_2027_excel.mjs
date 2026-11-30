import { generateSchedule } from '../src/engine/shiftEngine.js';
import { buildDynamicMasterMonths } from '../src/engine/dynamicScheduleService.js';
import { DEFAULT_SLOT_MEMBERS } from '../src/data/slotMembersData.js';

const schedule = generateSchedule(2027, 'NORMAL_9', DEFAULT_SLOT_MEMBERS);
const dynamicMonths = buildDynamicMasterMonths(schedule, 2027, DEFAULT_SLOT_MEMBERS);

console.log('--- 2027 Months Structure ---');
dynamicMonths.forEach(m => {
  console.log(`\n[${m.month}월] Days: ${m.days.length}, Remark: ${m.remark.split('\n')[0]}`);
  m.members.forEach(mem => {
    const shiftStr = mem.shifts.map(s => s.code).join(' ');
    console.log(`  [${mem.unit}호기] S${mem.slotNo} ${mem.name.padEnd(4, ' ')} : ${shiftStr.slice(0, 30)}...`);
  });
});
