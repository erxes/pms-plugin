/**
 * What core's timeline says when a folio's balance changes, in Mongolian. A line the system
 * posted has a sentence per kind, so its name is said in the member's language too.
 */
export const FOLIO_SUMMARIES = {
  'Payment received on folio {{folio}}': '{{folio}} фолиод төлбөр орлоо',
  'Payment refunded on folio {{folio}}': '{{folio}} фолиогоос төлбөр буцаагдлаа',
  'Folio {{folio}}: {{line}} added': '{{folio}} фолио: {{line}} нэмэгдлээ',
  'Folio {{folio}}: {{line}} (adjustment)': '{{folio}} фолио: {{line}} (залруулга)',
  'Folio {{folio}}: {{line}} (discount)': '{{folio}} фолио: {{line}} (хөнгөлөлт)',
  'Folio {{folio}}: {{line}} voided': '{{folio}} фолио: {{line}} хүчингүй боллоо',
  'Folio {{folio}}: Room night of {{date}} voided':
    '{{folio}} фолио: байрлах шөнө ({{date}}) хүчингүй боллоо',
  'Folio {{folio}}: Discount of {{date}} voided':
    '{{folio}} фолио: хөнгөлөлт ({{date}}) хүчингүй боллоо',
  'Folio {{folio}}: No-show fee voided': '{{folio}} фолио: ирээгүйн төлбөр хүчингүй боллоо',
  'Folio {{folio}}: Cancellation fee voided': '{{folio}} фолио: цуцлалтын төлбөр хүчингүй боллоо',
  'Folio {{folio}}: Early departure fee voided':
    '{{folio}} фолио: эрт гарсны төлбөр хүчингүй боллоо',
  'Folio {{folio}}: Shortened stay fee voided':
    '{{folio}} фолио: хоног богиносгосны төлбөр хүчингүй боллоо',
  'Folio {{folio}}: {{line}} moved to {{to}}': '{{folio}} фолио: {{line}} {{to}} фолио руу шилжлээ',
  'Folio {{folio}}: Room night of {{date}} moved to {{to}}':
    '{{folio}} фолио: байрлах шөнө ({{date}}) {{to}} фолио руу шилжлээ',
  'Folio {{folio}}: Discount of {{date}} moved to {{to}}':
    '{{folio}} фолио: хөнгөлөлт ({{date}}) {{to}} фолио руу шилжлээ',
  'Folio {{folio}}: No-show fee moved to {{to}}':
    '{{folio}} фолио: ирээгүйн төлбөр {{to}} фолио руу шилжлээ',
  'Folio {{folio}}: Cancellation fee moved to {{to}}':
    '{{folio}} фолио: цуцлалтын төлбөр {{to}} фолио руу шилжлээ',
  'Folio {{folio}}: Early departure fee moved to {{to}}':
    '{{folio}} фолио: эрт гарсны төлбөр {{to}} фолио руу шилжлээ',
  'Folio {{folio}}: Shortened stay fee moved to {{to}}':
    '{{folio}} фолио: хоног богиносгосны төлбөр {{to}} фолио руу шилжлээ',
  'Folio {{folio}}: {{line}} moved from {{from}}':
    '{{folio}} фолио: {{line}} {{from}} фолиогоос шилжиж ирлээ',
  'Folio {{folio}}: Room night of {{date}} moved from {{from}}':
    '{{folio}} фолио: байрлах шөнө ({{date}}) {{from}} фолиогоос шилжиж ирлээ',
  'Folio {{folio}}: Discount of {{date}} moved from {{from}}':
    '{{folio}} фолио: хөнгөлөлт ({{date}}) {{from}} фолиогоос шилжиж ирлээ',
  'Folio {{folio}}: No-show fee moved from {{from}}':
    '{{folio}} фолио: ирээгүйн төлбөр {{from}} фолиогоос шилжиж ирлээ',
  'Folio {{folio}}: Cancellation fee moved from {{from}}':
    '{{folio}} фолио: цуцлалтын төлбөр {{from}} фолиогоос шилжиж ирлээ',
  'Folio {{folio}}: Early departure fee moved from {{from}}':
    '{{folio}} фолио: эрт гарсны төлбөр {{from}} фолиогоос шилжиж ирлээ',
  'Folio {{folio}}: Shortened stay fee moved from {{from}}':
    '{{folio}} фолио: хоног богиносгосны төлбөр {{from}} фолиогоос шилжиж ирлээ',
  'Folio {{folio}}: No-show fee': '{{folio}} фолио: ирээгүйн төлбөр бичигдлээ',
  'Folio {{folio}}: Cancellation fee': '{{folio}} фолио: цуцлалтын төлбөр бичигдлээ',
  'Folio {{folio}}: Shortened stay fee': '{{folio}} фолио: хоног богиносгосны төлбөр бичигдлээ',
  'Folio {{folio}}: Left on {{date}}, before {{checkOut}}':
    '{{folio}} фолио: эрт гарлаа, {{date}} (гарах өдөр нь {{checkOut}} байсан)',
  'Folio {{folio}}: Folio payer changed': '{{folio}} фолио: төлөгч солигдлоо',
  'Folio {{folio}}: Room charges posted at check-in':
    '{{folio}} фолио: бүртгэлийн үед байрлах шөнийн төлбөр бичигдлээ',
  'Folio {{folio}}: Room night of {{date}} posted':
    '{{folio}} фолио: байрлах шөнө ({{date}}) бичигдлээ',
  'Folio {{folio}}: Stay extended to {{checkOut}}':
    '{{folio}} фолио: байрлалт {{checkOut}} хүртэл сунгагдлаа',
  'Folio {{folio}}: Check {{check}} charged': '{{folio}} фолио: {{check}} чек бичигдлээ',
  'Folio {{folio}}: Payment recorded (cash)': '{{folio}} фолио: бэлэн мөнгөний төлбөр бүртгэгдлээ',
  'Folio {{folio}}: Payment recorded (card)': '{{folio}} фолио: картын төлбөр бүртгэгдлээ',
  'Folio {{folio}}: Payment recorded (bank transfer)':
    '{{folio}} фолио: банкны шилжүүлгийн төлбөр бүртгэгдлээ',
  'Folio {{folio}}: Payment recorded (ota)': '{{folio}} фолио: OTA-ийн төлбөр бүртгэгдлээ',
  'Folio {{folio}}: Payment recorded (other)': '{{folio}} фолио: бусад төлбөр бүртгэгдлээ',
  'Folio {{folio}}: Payment refunded: {{reason}}': '{{folio}} фолио: төлбөр буцаагдлаа: {{reason}}',
  'Folio {{folio}}: Payment refunded: Changed on {{ota}}':
    '{{folio}} фолио: {{ota}} дээр өөрчлөгдсөн тул төлбөр буцаагдлаа',
  'Folio {{folio}}: Payment refunded: Cancelled on {{ota}}':
    '{{folio}} фолио: {{ota}} дээр цуцлагдсан тул төлбөр буцаагдлаа',
  'Folio {{folio}}: Recorded payment removed: {{reason}}':
    '{{folio}} фолио: бүртгэсэн төлбөр устгагдлаа: {{reason}}',
  'Folio {{folio}}: Payment pending': '{{folio}} фолио: төлбөр хүлээгдэж байна',
  'Folio {{folio}}: Payment paid': '{{folio}} фолио: төлбөр төлөгдлөө',
  'Folio {{folio}}: Payment refunded': '{{folio}} фолио: төлбөр буцаагдлаа',
  'Folio {{folio}}: Payment cancelled': '{{folio}} фолио: төлбөр цуцлагдлаа',
  'Folio {{folio}}: Payment expired': '{{folio}} фолио: төлбөрийн хугацаа дууслаа',
  'Folio {{folio}}: Payment failed': '{{folio}} фолио: төлбөр амжилтгүй боллоо',
} as const;
