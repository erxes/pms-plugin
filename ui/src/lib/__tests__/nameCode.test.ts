import { describe, expect, it } from 'vite-plus/test';
import { codeOf } from '~/lib/nameCode.ts';

describe('codes generated from property and room type names', () => {
  it.each([
    ['Гэр бүлийн өрөө', 'GBU'],
    ['Хүүхэд', 'KHUUKHED'],
    ['Жижиг', 'JIJIG'],
    ['Дэвшил', 'DEVSHIL'],
    ['Цэлмэг', 'TSELMEG'],
    ['Чамин', 'CHAMIN'],
    ['Мөнгөн', 'MUNGUN'],
    ['Ёс', 'YOS'],
    ['Сувд', 'SUVD'],
    ['Баянзүрх', 'BAYANZURKH'],
    ['Төв', 'TUV'],
    ['Юү', 'YUU'],
    ['Ялалт', 'YALALT'],
    ['Гавьяа', 'GAVIYAA'],
    ['Идэр', 'IDER'],
    ['Хөвсгөл', 'KHUVSGUL'],
    ['Дархан', 'DARKHAN'],
    ['Премьер', 'PRYEMIYER'],
    ['Фламинго', 'FLAMINGO'],
    ['  Café  ', 'CAFE'],
    ['  King-size   2 ', 'K2'],
    ['Supercalifragilistic', 'SUPERCALIF'],
    ['  •  ', ''],
  ])('generates the code for %s', (name, expected) => {
    expect(codeOf(name)).toBe(expected);
  });
});
