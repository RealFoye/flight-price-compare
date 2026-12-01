/** 常用城市三字码（城市码，不是机场码：北京是 BJS，涵盖首都和大兴两个机场） */
export const cities: { name: string; code: string }[] = [
  { name: '北京', code: 'BJS' },
  { name: '上海', code: 'SHA' },
  { name: '广州', code: 'CAN' },
  { name: '深圳', code: 'SZX' },
  { name: '成都', code: 'CTU' },
  { name: '重庆', code: 'CKG' },
  { name: '杭州', code: 'HGH' },
  { name: '西安', code: 'SIA' },
  { name: '南京', code: 'NKG' },
  { name: '武汉', code: 'WUH' },
  { name: '长沙', code: 'CSX' },
  { name: '昆明', code: 'KMG' },
  { name: '厦门', code: 'XMN' },
  { name: '青岛', code: 'TAO' },
  { name: '大连', code: 'DLC' },
  { name: '沈阳', code: 'SHE' },
  { name: '哈尔滨', code: 'HRB' },
  { name: '长春', code: 'CGQ' },
  { name: '天津', code: 'TSN' },
  { name: '郑州', code: 'CGO' },
  { name: '济南', code: 'TNA' },
  { name: '福州', code: 'FOC' },
  { name: '泉州', code: 'JJN' },
  { name: '海口', code: 'HAK' },
  { name: '三亚', code: 'SYX' },
  { name: '贵阳', code: 'KWE' },
  { name: '南宁', code: 'NNG' },
  { name: '桂林', code: 'KWL' },
  { name: '乌鲁木齐', code: 'URC' },
  { name: '兰州', code: 'LHW' },
  { name: '银川', code: 'INC' },
  { name: '西宁', code: 'XNN' },
  { name: '呼和浩特', code: 'HET' },
  { name: '太原', code: 'TYN' },
  { name: '石家庄', code: 'SJW' },
  { name: '合肥', code: 'HFE' },
  { name: '南昌', code: 'KHN' },
  { name: '拉萨', code: 'LXA' },
  { name: '宁波', code: 'NGB' },
  { name: '温州', code: 'WNZ' },
  { name: '无锡', code: 'WUX' },
  { name: '珠海', code: 'ZUH' },
  { name: '揭阳', code: 'SWA' },
  { name: '烟台', code: 'YNT' },
  { name: '丽江', code: 'LJG' },
  { name: '西双版纳', code: 'JHG' },
  { name: '香港', code: 'HKG' },
  { name: '澳门', code: 'MFM' },
  { name: '台北', code: 'TPE' },
];

/** 把用户输入的城市名或三字码转成三字码；认不出来返回 undefined */
export function resolveCity(input: string): string | undefined {
  const s = input.trim();
  if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();
  const name = s.replace(/市$/, '');
  return cities.find((c) => c.name === name)?.code;
}

export function cityName(code: string): string {
  return cities.find((c) => c.code === code.toUpperCase())?.name ?? code.toUpperCase();
}
