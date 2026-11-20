/* 纯算法农历：公历↔农历、干支年、农历节日、24 节气。
 * 不依赖 Intl 中国历法（小程序环境支持不稳定），使用标准 lunarInfo 表（1900-2100）。
 * 节气日表复用 H5 由 cnlunar 生成的 2000-2070 数据，范围外回退寿星公式。 */

/* 每年农历信息：bit 15-4=各月大小(1大30/0小29)，bit 3-0=闰月月份(0无闰) */
const LUNAR_INFO = [
  0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2,//1900-1909
  0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977,//1910-1919
  0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970,//1920-1929
  0x06566,0x0d4a0,0x0ea50,0x06e95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950,//1930-1939
  0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557,//1940-1949
  0x06ca0,0x0b550,0x15355,0x04da0,0x0a5d0,0x14573,0x052d0,0x0a9a8,0x0e950,0x06aa0,//1950-1959
  0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0,//1960-1969
  0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b5a0,0x195a6,//1970-1979
  0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570,//1980-1989
  0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x05ac0,0x0ab60,0x096d5,0x092e0,//1990-1999
  0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5,//2000-2009
  0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930,//2010-2019
  0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530,//2020-2029
  0x05aa0,0x076a3,0x096d0,0x04bd7,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45,//2030-2039
  0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0,//2040-2049
  0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06b20,0x1a6c4,0x0aae0,//2050-2059
  0x0a2e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4,//2060-2069
  0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0,//2070-2079
  0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160,//2080-2089
  0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a2d0,0x0d150,0x0f252,//2090-2099
  0x0d520 //2100
];

const BASE = 1900;
const GAN = ['甲','乙','丙','丁','戊','己','庚','辛','壬','癸'];
const ZHI = ['子','丑','寅','卯','辰','巳','午','未','申','酉','戌','亥'];
const MONTHS = ['正','二','三','四','五','六','七','八','九','十','冬','腊'];
const DIGITS = ['一','二','三','四','五','六','七','八','九'];

function leapMonth(y) { return LUNAR_INFO[y - BASE] & 0xf; }
function leapDays(y) {
  if (leapMonth(y)) return (LUNAR_INFO[y - BASE] & 0x10000) ? 30 : 29;
  return 0;
}
function monthDays(y, m) { return (LUNAR_INFO[y - BASE] & (0x10000 >> m)) ? 30 : 29; }
function yearDays(y) {
  let sum = 348;
  for (let i = 0x8000; i > 0x8; i >>= 1) sum += (LUNAR_INFO[y - BASE] & i) ? 1 : 0;
  return sum + leapDays(y);
}

/* 公历 1900-01-31 为农历 1900 正月初一 */
function solarToLunar(date) {
  const sy = date.getFullYear(), sm = date.getMonth() + 1, sd = date.getDate();
  if (sy < BASE || sy > 2100) return null;
  let offset = Math.floor((Date.UTC(sy, sm - 1, sd) - Date.UTC(BASE, 0, 31)) / 86400000);
  let y = BASE;
  for (; y <= 2100 && offset >= 0; y += 1) {
    const days = yearDays(y);
    if (offset < days) break;
    offset -= days;
  }
  if (y > 2100) return null;
  const leap = leapMonth(y);
  let m = 1, isLeap = false;
  while (m <= 12) {
    let days;
    if (leap > 0 && m === leap + 1 && !isLeap) { m -= 1; isLeap = true; days = leapDays(y); }
    else days = monthDays(y, m);
    if (isLeap && m === leap + 1) isLeap = false;
    if (offset < days) break;
    offset -= days;
    m += 1;
    if (isLeap) { /* keep */ }
  }
  const d = offset + 1;
  return { year: y, month: m, day: d, leap: isLeap };
}

function ganZhiYear(year) {
  return GAN[((year - 4) % 10 + 10) % 10] + ZHI[((year - 4) % 12 + 12) % 12];
}
function lunarDayName(day) {
  if (day === 10) return '初十';
  if (day === 20) return '二十';
  if (day === 30) return '三十';
  if (day < 10) return '初' + DIGITS[day - 1];
  if (day < 20) return '十' + DIGITS[day - 11];
  return '廿' + DIGITS[day - 21];
}
function lunarMonthName(m, leap) { return (leap ? '闰' : '') + MONTHS[m - 1] + '月'; }

/* ---------------- 节气 ---------------- */
const TERMS = ["小寒","大寒","立春","雨水","惊蛰","春分","清明","谷雨","立夏","小满","芒种","夏至","小暑","大暑","立秋","处暑","白露","秋分","寒露","霜降","立冬","小雪","大雪","冬至"];
const TERM_C = [5.4055,20.12,3.87,18.73,5.63,20.646,4.81,20.1,5.52,21.04,5.678,21.37,7.108,22.83,7.5,23.13,7.646,23.042,8.318,23.438,7.438,22.36,7.18,21.94];
/* 2000-2070 由 cnlunar 生成的精确节气日（完整表见 lunar-term-data.js） */
let TERM_DAYS = {};
let TERMS_FULL = TERMS;
try {
  const td = require('./lunar-term-data');
  if (td && td.TERM_DAYS) TERM_DAYS = td.TERM_DAYS;
  if (td && td.TERMS && td.TERMS.length === 24) TERMS_FULL = td.TERMS;
} catch (error) { /* 用内置回退 */ }

function termOf(date) {
  const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate();
  let days = TERM_DAYS[y];
  if (!days || days.length !== 24) {
    const yy = ((y % 100) + 100) % 100;
    days = TERM_C.map(function (c) { return Math.floor(yy * 0.2422 + c) - Math.floor(yy / 4); });
  }
  for (let i = 0; i < 24; i += 1) {
    if ((Math.floor(i / 2) + 1) === m && days[i] === d) return TERMS_FULL[i];
  }
  return '';
}

/* ---------------- 节日 ---------------- */
const SOLAR_FESTIVALS = {
  '1-1':'元旦','2-14':'情人节','3-8':'妇女节','3-12':'植树节','4-1':'愚人节',
  '5-1':'劳动节','5-4':'青年节','6-1':'儿童节','7-1':'建党节','8-1':'建军节',
  '9-10':'教师节','10-1':'国庆节','12-24':'平安夜','12-25':'圣诞节'
};
const LUNAR_FESTIVALS = {
  '1-1':'春节','1-15':'元宵节','2-2':'龙抬头','3-3':'上巳节','5-5':'端午节',
  '7-7':'七夕','7-15':'中元节','8-15':'中秋节','9-9':'重阳节','10-1':'寒衣节',
  '10-15':'下元节','12-8':'腊八节','12-23':'小年'
};
function nthWeekday(year, month, w, n) {
  const offset = (w - new Date(year, month - 1, 1).getDay() + 7) % 7;
  return 1 + offset + (n - 1) * 7;
}
function festivalOf(date) {
  const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate();
  if (SOLAR_FESTIVALS[m + '-' + d]) return SOLAR_FESTIVALS[m + '-' + d];
  if (m === 5 && d === nthWeekday(y, 5, 0, 2)) return '母亲节';
  if (m === 6 && d === nthWeekday(y, 6, 0, 3)) return '父亲节';
  if (m === 11 && d === nthWeekday(y, 11, 4, 4)) return '感恩节';
  const l = solarToLunar(date);
  if (!l) return '';
  if (l.month === 12 && !l.leap && l.day === 29 && monthDays(l.year, 12) === 29) return '除夕';
  if (l.month === 12 && !l.leap && l.day === 30) return '除夕';
  if (l.leap) return '';
  return LUNAR_FESTIVALS[l.month + '-' + l.day] || '';
}

module.exports = {
  solarToLunar: solarToLunar,
  ganZhiYear: ganZhiYear,
  lunarDayName: lunarDayName,
  lunarMonthName: lunarMonthName,
  termOf: termOf,
  festivalOf: festivalOf,
  /* 顶部问候第二行："丙午年农历十月初八 · 周二"（无秒） */
  greetingLunar: function (date) {
    const l = solarToLunar(date);
    const week = ['周日','周一','周二','周三','周四','周五','周六'][date.getDay()];
    const gz = ganZhiYear(date.getFullYear());
    if (!l) return gz + '年 · ' + week;
    return gz + '年农历' + lunarMonthName(l.month, l.leap) + lunarDayName(l.day) + ' · ' + week;
  }
};
