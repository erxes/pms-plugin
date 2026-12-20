/** What core's timeline says about reservations, holds and stays, in Mongolian. */
export const BOOKING_SUMMARIES = {
  'Reservation {{number}}, {{checkIn}} to {{checkOut}}':
    '{{number}} захиалга үүслээ: {{checkIn}} – {{checkOut}}',
  'Reservation {{number}} confirmed, {{checkIn}} to {{checkOut}}':
    '{{number}} захиалга баталгаажлаа: {{checkIn}} – {{checkOut}}',
  'Reservation {{number}}: stay changed': '{{number}} захиалга: байрлах хугацаа өөрчлөгдлөө',
  'Reservation {{number}}: stay extended to {{checkOut}}':
    '{{number}} захиалга: байрлалт {{checkOut}} хүртэл сунгагдлаа',
  'Reservation {{number}}: details changed': '{{number}} захиалга: мэдээлэл өөрчлөгдлөө',
  'Reservation {{number}}: discount changed': '{{number}} захиалга: хөнгөлөлт өөрчлөгдлөө',
  'Reservation {{number}}: customer changed': '{{number}} захиалга: харилцагч солигдлоо',
  'Reservation {{number}}: room {{room}} assigned': '{{number}} захиалга: {{room}} өрөө оноогдлоо',
  'Reservation {{number}}: room unassigned': '{{number}} захиалга: өрөөг чөлөөллөө',
  'Reservation {{number}}: held until {{until}}':
    '{{number}} захиалга: {{until}} хүртэл түр барина',
  'Reservation {{number}}: rooming list updated':
    '{{number}} захиалга: зочдын өрөөний хуваарилалт шинэчлэгдлээ',
  'Reservation {{number}}: deposit paid, but no room is free':
    '{{number}} захиалга: урьдчилгаа төлөгдсөн ч сул өрөө алга',
  'Reservation {{number}} cancelled: {{reason}}': '{{number}} захиалга цуцлагдлаа: {{reason}}',
  'Reservation {{number}} cancelled: Cancelled on {{ota}}':
    '{{number}} захиалга {{ota}} дээр цуцлагдлаа',
  'Reservation {{number}} cancelled: Cancelled by the guest on the website':
    '{{number}} захиалгыг зочин вэб сайтаас цуцаллаа',
  'Reservation {{number}} did not arrive': '{{number}} захиалгын зочин ирээгүй',
  // How the summary read before a no-show stopped storing a reason; old rows still say it.
  'Reservation {{number}} did not arrive: The guest did not arrive':
    '{{number}} захиалгын зочин ирээгүй',
  'Held a {{roomType}} room, {{checkIn}} to {{checkOut}}':
    '{{roomType}} өрөө түр барилаа: {{checkIn}} – {{checkOut}}',
  'Released the held room, {{checkIn}} to {{checkOut}}':
    'Түр барьсан өрөөг суллалаа: {{checkIn}} – {{checkOut}}',
  'The held room became reservation {{number}}': 'Түр барьсан өрөө {{number}} захиалга боллоо',
  'Checked in to room {{room}} ({{number}})': '{{room}} өрөөнд бүртгэгдлээ ({{number}})',
  'Checked out of room {{room}} ({{number}})': '{{room}} өрөөнөөс гарлаа ({{number}})',
  'Moved from room {{from}} to {{to}} ({{number}})':
    '{{from}} өрөөнөөс {{to}} өрөөнд шилжлээ ({{number}})',
  'Booking {{guest}} from {{ota}} needs attention': '{{ota}}-ийн {{guest}} захиалгыг шалгана уу',
  'Reservation {{number}} from {{ota}} overbooked {{nights}} night(s)':
    '{{ota}}-ийн {{number}} захиалга {{nights}} шөнөөр илүү зарагдлаа',
  '{{property}} connected to the channel manager': '{{property}} сувгийн менежерт холбогдлоо',
  '{{property}}: the channel manager has failed for 30 minutes':
    '{{property}}: сувгийн менежер 30 минут ажиллахгүй байна',
  "{{property}}: the channel manager refused PMS's key":
    '{{property}}: сувгийн менежер PMS-ийн түлхүүрийг хүлээж авсангүй',
  '{{property}}: PMS stopped sending to the channel manager after {{failures}} failed tries':
    '{{property}}: {{failures}} удаа амжилтгүй болсны дараа PMS сувгийн менежерт илгээхээ зогсоолоо',
} as const;
