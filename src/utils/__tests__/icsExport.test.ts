import { describe, it, expect } from 'vitest';
import { ShiftEngine } from '../../engine/shiftEngine';
import { DEFAULT_SLOT_MEMBERS } from '../../data/slotMembersData';
import {
  generateICSFile,
  buildGoogleCalendarSingleEventUrl,
} from '../icsExport';
import { WorkRecord } from '../../engine/reliefEngine';

describe('icsExport (Google & Naver Calendar compatibility)', () => {
  it('generates RFC5545 compliant ICS with Asia/Seoul VTIMEZONE, next-day 00:00 end for A shifts, and leave/relief records', () => {
    const engine = new ShiftEngine();
    const s2027 = engine.generateSchedule('2027-01-01', '2027-01-10', 'NORMAL_9', DEFAULT_SLOT_MEMBERS);

    const workRecords: WorkRecord[] = [
      {
        id: 'leave-1',
        date: '2027-01-05',
        worker_name: '박상현',
        slot_no: 5,
        record_type: 'LEAVE',
        sub_type: '출장',
        own_scheduled_shift: 'N',
        unit_no: 4,
        matched_counterpart: '송명관',
        status: 'APPROVED',
      },
      {
        id: 'relief-1',
        date: '2027-01-06',
        worker_name: '박상현',
        slot_no: 5,
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        relief_shift: 'N',
        own_scheduled_shift: 'N',
        unit_no: 3,
        matched_counterpart: '정영철',
        status: 'APPROVED',
      },
    ];

    const ics = generateICSFile(s2027, 5, '박상현', {
      startDate: '2027-01-01',
      endDate: '2027-01-10',
      workRecords,
      includeAlarm: true,
    });

    // Proper Asia/Seoul VTIMEZONE & no invalid T240000
    expect(ics).toContain('TZID:Asia/Seoul');
    expect(ics).toContain('DTSTART;TZID=Asia/Seoul:');
    expect(ics).not.toContain('T240000');

    // Jan 1 is A shift for 박상현 (16:00 -> next day 00:00)
    expect(ics).toContain('DTSTART;TZID=Asia/Seoul:20270101T160000');
    expect(ics).toContain('DTEND;TZID=Asia/Seoul:20270102T000000');

    // Leave (출장) & Relief (3호기 N 대근) included
    expect(ics).toContain('SUMMARY:[출장] (원근무 N)');
    expect(ics).toContain('SUMMARY:[대근] 3호기 N 근무');
    expect(ics).toContain('TRIGGER:-PT60M');
  });

  it('builds a valid Google Calendar template URL for single shift', () => {
    const url = buildGoogleCalendarSingleEventUrl('2027-01-01', 'A', '박상현', '4호기');
    expect(url).toContain('https://calendar.google.com/calendar/render?');
    expect(url).toContain('dates=20270101T160000%2F20270102T000000');
    expect(url).toContain('ctz=Asia%2FSeoul');
  });
});
