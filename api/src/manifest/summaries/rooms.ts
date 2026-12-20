/** What core's timeline says about rooms, cleaning, repairs, services and cash drawers, in Mongolian. */
export const ROOM_SUMMARIES = {
  'Room {{room}} is occupied: Check-in {{number}}':
    '{{room}} өрөө байрлаж буй: {{number}} бүртгэгдлээ',
  'Room {{room}} is vacant and dirty: Check-out {{number}}':
    '{{room}} өрөө сул, бохир: {{number}} гарлаа',
  'Room {{room}} is occupied: {{number}} moved in':
    '{{room}} өрөө байрлаж буй: {{number}} энэ өрөөнд шилжлээ',
  'Room {{room}} is vacant and dirty: {{number}} moved out':
    '{{room}} өрөө сул, бохир: {{number}} өөр өрөөнд шилжлээ',
  'Room {{room}} is occupied: Stay {{number}} imported':
    '{{room}} өрөө байрлаж буй: {{number}} хуучин системээс орж ирлээ',
  'Room {{room}} is vacant and clean: Cleaned': '{{room}} өрөө сул, цэвэр: цэвэрлэлээ',
  'Room {{room}} is inspected: Cleaned and inspected': '{{room}} өрөө шалгасан: цэвэрлэж, шалгалаа',
  'Room {{room}} is vacant and dirty: Cleaning reopened':
    '{{room}} өрөө сул, бохир: цэвэрлэгээг дахин нээлээ',
  'Room {{room}} is vacant and clean: Set by hand':
    '{{room}} өрөөг сул, цэвэр болгож гараар тохирууллаа',
  'Room {{room}} is vacant and dirty: Set by hand':
    '{{room}} өрөөг сул, бохир болгож гараар тохирууллаа',
  'Room {{room}} is inspected: Set by hand': '{{room}} өрөөг шалгасан болгож гараар тохирууллаа',
  'Room {{room}} is vacant and clean: Set by hand: {{reason}}':
    '{{room}} өрөөг сул, цэвэр болгож гараар тохирууллаа: {{reason}}',
  'Room {{room}} is vacant and dirty: Set by hand: {{reason}}':
    '{{room}} өрөөг сул, бохир болгож гараар тохирууллаа: {{reason}}',
  'Room {{room}} is inspected: Set by hand: {{reason}}':
    '{{room}} өрөөг шалгасан болгож гараар тохирууллаа: {{reason}}',
  'Room {{room}} is out of order': '{{room}} өрөө эвдрэлтэй',
  'Room {{room}} is out of order: {{reason}}': '{{room}} өрөө эвдрэлтэй: {{reason}}',
  'Room {{room}} is out of service': '{{room}} өрөө үйлчилгээнээс гарлаа',
  'Room {{room}} is out of service: {{reason}}': '{{room}} өрөө үйлчилгээнээс гарлаа: {{reason}}',
  'Room {{room}} is back in service': '{{room}} өрөө ашиглалтад буцлаа',
  'Room {{room}} is back in service: Clean it before selling':
    '{{room}} өрөө ашиглалтад буцлаа: зарахаас өмнө цэвэрлэнэ',
  'Housekeeping: checkout for room {{room}}': '{{room}} өрөө: гаралтын цэвэрлэгээ',
  'Housekeeping: stayover for room {{room}}': '{{room}} өрөө: байрлалтын цэвэрлэгээ',
  'Housekeeping: deep clean for room {{room}}': '{{room}} өрөө: гүн цэвэрлэгээ',
  'Housekeeping: touch up for room {{room}}': '{{room}} өрөө: шуурхай цэвэрлэгээ',
  'Housekeeping task assigned': 'Цэвэрлэгээний даалгавар хуваарилагдлаа',
  'Cleaned: waiting for inspection': 'Цэвэрлэлээ: шалгалт хүлээж байна',
  Cleaned: 'Цэвэрлэлээ',
  'Maintenance {{number}}: {{description}}': '{{number}} засвар: {{description}}',
  'Maintenance {{number}} assigned': '{{number}} засвар хуваарилагдлаа',
  'Maintenance {{number}} completed': '{{number}} засвар дууслаа',
  '{{service}} ×{{quantity}}': '{{service}} ×{{quantity}}',
  'Shift opened on {{drawer}}': '{{drawer}} кассанд ээлж нээгдлээ',
  'Cash put into {{drawer}}': '{{drawer}} кассанд бэлэн мөнгө орууллаа',
  'Cash taken out of {{drawer}}': '{{drawer}} кассаас бэлэн мөнгө гаргалаа',
  'Shift closed on {{drawer}}': '{{drawer}} кассны ээлж хаагдлаа',
} as const;
