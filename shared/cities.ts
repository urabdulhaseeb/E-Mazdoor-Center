import type { AppLanguage } from './types.ts';

export type ProvinceId =
  | 'punjab'
  | 'sindh'
  | 'kp'
  | 'balochistan'
  | 'ict'
  | 'ajk'
  | 'gb';

export interface ProvinceMeta {
  id: ProvinceId;
  en: string;
  ur: string;
}

export const PROVINCES: ProvinceMeta[] = [
  { id: 'punjab', en: 'Punjab', ur: 'پنجاب' },
  { id: 'sindh', en: 'Sindh', ur: 'سندھ' },
  { id: 'kp', en: 'Khyber Pakhtunkhwa', ur: 'خیبر پختونخوا' },
  { id: 'balochistan', en: 'Balochistan', ur: 'بلوچستان' },
  { id: 'ict', en: 'Islamabad Capital Territory', ur: 'وفاقی دارالحکومت اسلام آباد' },
  { id: 'ajk', en: 'Azad Jammu & Kashmir', ur: 'آزاد جموں و کشمیر' },
  { id: 'gb', en: 'Gilgit-Baltistan', ur: 'گلگت بلتستان' },
];

export interface CityEntry {
  id: string;
  en: string;
  ur: string;
  province: ProvinceId;
  popular: boolean;
  lat: number;
  lng: number;
  aliases: string[];
}

export const PAKISTAN_CITIES: CityEntry[] = [
  // ================= PUNJAB (40) =================
  {
    id: 'lahore',
    en: 'Lahore',
    ur: 'لاہور',
    province: 'punjab',
    popular: true,
    lat: 31.5204,
    lng: 74.3587,
    aliases: ['lahor', 'lhr', 'lahaur', 'لاھور'],
  },
  {
    id: 'faisalabad',
    en: 'Faisalabad',
    ur: 'فیصل آباد',
    province: 'punjab',
    popular: true,
    lat: 31.4504,
    lng: 73.135,
    aliases: ['fsd', 'lyallpur', 'faislabad', 'fasilabad', 'فیصلآباد'],
  },
  {
    id: 'rawalpindi',
    en: 'Rawalpindi',
    ur: 'راولپنڈی',
    province: 'punjab',
    popular: true,
    lat: 33.5651,
    lng: 73.0169,
    aliases: ['pindi', 'rwp', 'rawal pindi', 'پنڈی', 'راول پنڈی'],
  },
  {
    id: 'multan',
    en: 'Multan',
    ur: 'ملتان',
    province: 'punjab',
    popular: true,
    lat: 30.1575,
    lng: 71.5249,
    aliases: ['mooltan', 'multaan', 'mlx', 'ملتان شہر'],
  },
  {
    id: 'gujranwala',
    en: 'Gujranwala',
    ur: 'گوجرانوالہ',
    province: 'punjab',
    popular: true,
    lat: 32.1877,
    lng: 74.1945,
    aliases: ['gujran wala', 'gujranwalla', 'gjw', 'گوجرانوالا'],
  },
  {
    id: 'sialkot',
    en: 'Sialkot',
    ur: 'سیالکوٹ',
    province: 'punjab',
    popular: true,
    lat: 32.4945,
    lng: 74.5229,
    aliases: ['skt', 'sailkot', 'siyalkot'],
  },
  {
    id: 'bahawalpur',
    en: 'Bahawalpur',
    ur: 'بہاولپور',
    province: 'punjab',
    popular: true,
    lat: 29.3544,
    lng: 71.6911,
    aliases: ['bhawalpur', 'bwp', 'bahavalpur', 'بہاول پور'],
  },
  {
    id: 'sargodha',
    en: 'Sargodha',
    ur: 'سرگودھا',
    province: 'punjab',
    popular: false,
    lat: 32.074,
    lng: 72.6861,
    aliases: ['sargoda', 'sgd'],
  },
  {
    id: 'sahiwal',
    en: 'Sahiwal',
    ur: 'ساہیوال',
    province: 'punjab',
    popular: false,
    lat: 30.6682,
    lng: 73.1114,
    aliases: ['montgomery', 'sahiwaal'],
  },
  {
    id: 'dera_ghazi_khan',
    en: 'Dera Ghazi Khan',
    ur: 'ڈیرہ غازی خان',
    province: 'punjab',
    popular: false,
    lat: 30.0489,
    lng: 70.6455,
    aliases: ['dg khan', 'd g khan', 'dera ghazi', 'ڈی جی خان'],
  },
  {
    id: 'rahim_yar_khan',
    en: 'Rahim Yar Khan',
    ur: 'رحیم یار خان',
    province: 'punjab',
    popular: false,
    lat: 28.4212,
    lng: 70.2989,
    aliases: ['ryk', 'rahimyar khan', 'rahimyarkhan', 'رحیمیارخان'],
  },
  {
    id: 'sheikhupura',
    en: 'Sheikhupura',
    ur: 'شیخوپورہ',
    province: 'punjab',
    popular: false,
    lat: 31.7167,
    lng: 73.985,
    aliases: ['shekhupura', 'sheikhpura'],
  },
  {
    id: 'kasur',
    en: 'Kasur',
    ur: 'قصور',
    province: 'punjab',
    popular: false,
    lat: 31.1179,
    lng: 74.4408,
    aliases: ['qasur', 'qasoor', 'kasoor'],
  },
  {
    id: 'okara',
    en: 'Okara',
    ur: 'اوکاڑہ',
    province: 'punjab',
    popular: false,
    lat: 30.8081,
    lng: 73.4534,
    aliases: ['okaara'],
  },
  {
    id: 'gujrat',
    en: 'Gujrat',
    ur: 'گجرات',
    province: 'punjab',
    popular: false,
    lat: 32.5731,
    lng: 74.075,
    aliases: ['gujraat'],
  },
  {
    id: 'jhelum',
    en: 'Jhelum',
    ur: 'جہلم',
    province: 'punjab',
    popular: false,
    lat: 32.9425,
    lng: 73.7257,
    aliases: ['jehlum', 'jehlam'],
  },
  {
    id: 'chakwal',
    en: 'Chakwal',
    ur: 'چکوال',
    province: 'punjab',
    popular: false,
    lat: 32.9328,
    lng: 72.863,
    aliases: ['chakwaal'],
  },
  {
    id: 'attock',
    en: 'Attock',
    ur: 'اٹک',
    province: 'punjab',
    popular: false,
    lat: 33.766,
    lng: 72.3609,
    aliases: ['atok', 'campbellpur'],
  },
  {
    id: 'mianwali',
    en: 'Mianwali',
    ur: 'میانوالی',
    province: 'punjab',
    popular: false,
    lat: 32.5839,
    lng: 71.537,
    aliases: ['mian wali'],
  },
  {
    id: 'bhakkar',
    en: 'Bhakkar',
    ur: 'بھکر',
    province: 'punjab',
    popular: false,
    lat: 31.6333,
    lng: 71.0667,
    aliases: ['bhakar'],
  },
  {
    id: 'khanewal',
    en: 'Khanewal',
    ur: 'خانیوال',
    province: 'punjab',
    popular: false,
    lat: 30.3017,
    lng: 71.9321,
    aliases: ['khaniwal', 'khanewaal'],
  },
  {
    id: 'vehari',
    en: 'Vehari',
    ur: 'وہاڑی',
    province: 'punjab',
    popular: false,
    lat: 30.0452,
    lng: 72.3489,
    aliases: ['vihari'],
  },
  {
    id: 'lodhran',
    en: 'Lodhran',
    ur: 'لودھراں',
    province: 'punjab',
    popular: false,
    lat: 29.5339,
    lng: 71.6324,
    aliases: ['lodran'],
  },
  {
    id: 'muzaffargarh',
    en: 'Muzaffargarh',
    ur: 'مظفرگڑھ',
    province: 'punjab',
    popular: false,
    lat: 30.0736,
    lng: 71.1805,
    aliases: ['muzafar garh', 'muzaffar garh', 'مظفر گڑھ'],
  },
  {
    id: 'layyah',
    en: 'Layyah',
    ur: 'لیہ',
    province: 'punjab',
    popular: false,
    lat: 30.9693,
    lng: 70.9428,
    aliases: ['leiah', 'laiya'],
  },
  {
    id: 'rajanpur',
    en: 'Rajanpur',
    ur: 'راجن پور',
    province: 'punjab',
    popular: false,
    lat: 29.1044,
    lng: 70.3301,
    aliases: ['rajan pur'],
  },
  {
    id: 'jhang',
    en: 'Jhang',
    ur: 'جھنگ',
    province: 'punjab',
    popular: false,
    lat: 31.2781,
    lng: 72.3317,
    aliases: ['jhang sadar'],
  },
  {
    id: 'toba_tek_singh',
    en: 'Toba Tek Singh',
    ur: 'ٹوبہ ٹیک سنگھ',
    province: 'punjab',
    popular: false,
    lat: 30.9713,
    lng: 72.4827,
    aliases: ['tts', 'toba', 'ٹوبہ'],
  },
  {
    id: 'narowal',
    en: 'Narowal',
    ur: 'نارووال',
    province: 'punjab',
    popular: false,
    lat: 32.1014,
    lng: 74.873,
    aliases: ['naruwal'],
  },
  {
    id: 'hafizabad',
    en: 'Hafizabad',
    ur: 'حافظ آباد',
    province: 'punjab',
    popular: false,
    lat: 32.0712,
    lng: 73.6895,
    aliases: ['hafiz abad', 'حافظآباد'],
  },
  {
    id: 'mandi_bahauddin',
    en: 'Mandi Bahauddin',
    ur: 'منڈی بہاؤالدین',
    province: 'punjab',
    popular: false,
    lat: 32.5861,
    lng: 73.4917,
    aliases: ['mbdin', 'mandi bahaudin', 'mandi'],
  },
  {
    id: 'pakpattan',
    en: 'Pakpattan',
    ur: 'پاکپتن',
    province: 'punjab',
    popular: false,
    lat: 30.3431,
    lng: 73.3894,
    aliases: ['pak pattan', 'پاک پتن'],
  },
  {
    id: 'bahawalnagar',
    en: 'Bahawalnagar',
    ur: 'بہاولنگر',
    province: 'punjab',
    popular: false,
    lat: 29.9987,
    lng: 73.2536,
    aliases: ['bahawal nagar', 'بہاول نگر'],
  },
  {
    id: 'khushab',
    en: 'Khushab',
    ur: 'خوشاب',
    province: 'punjab',
    popular: false,
    lat: 32.2967,
    lng: 72.3525,
    aliases: ['khoshab', 'jauharabad'],
  },
  {
    id: 'nankana_sahib',
    en: 'Nankana Sahib',
    ur: 'ننکانہ صاحب',
    province: 'punjab',
    popular: false,
    lat: 31.4492,
    lng: 73.7125,
    aliases: ['nankana'],
  },
  {
    id: 'chiniot',
    en: 'Chiniot',
    ur: 'چنیوٹ',
    province: 'punjab',
    popular: false,
    lat: 31.72,
    lng: 72.9789,
    aliases: ['chinyot'],
  },
  {
    id: 'wazirabad',
    en: 'Wazirabad',
    ur: 'وزیرآباد',
    province: 'punjab',
    popular: false,
    lat: 32.4432,
    lng: 74.12,
    aliases: ['wazir abad', 'وزیر آباد'],
  },
  {
    id: 'kamoke',
    en: 'Kamoke',
    ur: 'کامونکی',
    province: 'punjab',
    popular: false,
    lat: 31.9765,
    lng: 74.222,
    aliases: ['kamoki'],
  },
  {
    id: 'muridke',
    en: 'Muridke',
    ur: 'مریدکے',
    province: 'punjab',
    popular: false,
    lat: 31.802,
    lng: 74.255,
    aliases: ['mureedke', 'muridkay'],
  },
  {
    id: 'sadiqabad',
    en: 'Sadiqabad',
    ur: 'صادق آباد',
    province: 'punjab',
    popular: false,
    lat: 28.3062,
    lng: 70.1307,
    aliases: ['sadiq abad', 'صادقآباد'],
  },

  // ================= SINDH (20) =================
  {
    id: 'karachi',
    en: 'Karachi',
    ur: 'کراچی',
    province: 'sindh',
    popular: true,
    lat: 24.8607,
    lng: 67.0011,
    aliases: ['khi', 'krachi', 'karchee', 'کرائچی'],
  },
  {
    id: 'hyderabad',
    en: 'Hyderabad',
    ur: 'حیدرآباد',
    province: 'sindh',
    popular: true,
    lat: 25.396,
    lng: 68.3578,
    aliases: ['hyd', 'haiderabad', 'hyderbad', 'حیدر آباد'],
  },
  {
    id: 'sukkur',
    en: 'Sukkur',
    ur: 'سکھر',
    province: 'sindh',
    popular: false,
    lat: 27.7052,
    lng: 68.8574,
    aliases: ['sakhar', 'sakkhar', 'sukkar'],
  },
  {
    id: 'larkana',
    en: 'Larkana',
    ur: 'لاڑکانہ',
    province: 'sindh',
    popular: false,
    lat: 27.559,
    lng: 68.212,
    aliases: ['larkano', 'لارکانہ'],
  },
  {
    id: 'nawabshah',
    en: 'Nawabshah (Shaheed Benazirabad)',
    ur: 'نواب شاہ (شہید بینظیرآباد)',
    province: 'sindh',
    popular: false,
    lat: 26.2483,
    lng: 68.4096,
    aliases: ['nawabshah', 'nawab shah', 'shaheed benazirabad', 'benazirabad', 'نوابشاہ', 'نواب شاہ', 'شہید بینظیر آباد'],
  },
  {
    id: 'mirpur_khas',
    en: 'Mirpur Khas',
    ur: 'میرپور خاص',
    province: 'sindh',
    popular: false,
    lat: 25.5269,
    lng: 69.0111,
    aliases: ['mirpurkhas', 'میرپورخاص'],
  },
  {
    id: 'jacobabad',
    en: 'Jacobabad',
    ur: 'جیکب آباد',
    province: 'sindh',
    popular: false,
    lat: 28.2769,
    lng: 68.4514,
    aliases: ['jacob abad', 'جیکبآباد'],
  },
  {
    id: 'shikarpur',
    en: 'Shikarpur',
    ur: 'شکارپور',
    province: 'sindh',
    popular: false,
    lat: 27.9556,
    lng: 68.6382,
    aliases: ['shikar pur', 'شکار پور'],
  },
  {
    id: 'khairpur',
    en: 'Khairpur',
    ur: 'خیرپور',
    province: 'sindh',
    popular: false,
    lat: 27.5295,
    lng: 68.7592,
    aliases: ['khairpur mirs', 'خیر پور'],
  },
  {
    id: 'dadu',
    en: 'Dadu',
    ur: 'دادو',
    province: 'sindh',
    popular: false,
    lat: 26.7319,
    lng: 67.775,
    aliases: ['dadoo'],
  },
  {
    id: 'tando_allahyar',
    en: 'Tando Allahyar',
    ur: 'ٹنڈو الہیار',
    province: 'sindh',
    popular: false,
    lat: 25.4667,
    lng: 68.7167,
    aliases: ['tando alahyar', 'ٹنڈو اللہ یار'],
  },
  {
    id: 'tando_muhammad_khan',
    en: 'Tando Muhammad Khan',
    ur: 'ٹنڈو محمد خان',
    province: 'sindh',
    popular: false,
    lat: 25.1239,
    lng: 68.5389,
    aliases: ['tmk', 'tando m khan'],
  },
  {
    id: 'badin',
    en: 'Badin',
    ur: 'بدین',
    province: 'sindh',
    popular: false,
    lat: 24.656,
    lng: 68.837,
    aliases: ['badeen'],
  },
  {
    id: 'thatta',
    en: 'Thatta',
    ur: 'ٹھٹہ',
    province: 'sindh',
    popular: false,
    lat: 24.7461,
    lng: 67.9243,
    aliases: ['thata', 'thattha'],
  },
  {
    id: 'sanghar',
    en: 'Sanghar',
    ur: 'سانگھڑ',
    province: 'sindh',
    popular: false,
    lat: 26.0466,
    lng: 68.9481,
    aliases: ['sangar'],
  },
  {
    id: 'ghotki',
    en: 'Ghotki',
    ur: 'گھوٹکی',
    province: 'sindh',
    popular: false,
    lat: 28.006,
    lng: 69.3161,
    aliases: ['gotki'],
  },
  {
    id: 'kandhkot',
    en: 'Kandhkot',
    ur: 'کندھ کوٹ',
    province: 'sindh',
    popular: false,
    lat: 28.2439,
    lng: 69.1823,
    aliases: ['kandh kot', 'kandkot', 'کندھکوٹ'],
  },
  {
    id: 'jamshoro',
    en: 'Jamshoro',
    ur: 'جامشورو',
    province: 'sindh',
    popular: false,
    lat: 25.4361,
    lng: 68.2802,
    aliases: ['jam shoro', 'kotri'],
  },
  {
    id: 'umerkot',
    en: 'Umerkot',
    ur: 'عمرکوٹ',
    province: 'sindh',
    popular: false,
    lat: 25.3614,
    lng: 69.7361,
    aliases: ['umarkot', 'omar kot', 'عمر کوٹ'],
  },
  {
    id: 'mithi',
    en: 'Mithi',
    ur: 'مٹھی',
    province: 'sindh',
    popular: false,
    lat: 24.7337,
    lng: 69.7967,
    aliases: ['tharparkar', 'thar'],
  },

  // ================= KHYBER PAKHTUNKHWA (22) =================
  {
    id: 'peshawar',
    en: 'Peshawar',
    ur: 'پشاور',
    province: 'kp',
    popular: true,
    lat: 34.0151,
    lng: 71.5249,
    aliases: ['peshawer', 'pew', 'peshawr', 'پشا ور'],
  },
  {
    id: 'mardan',
    en: 'Mardan',
    ur: 'مردان',
    province: 'kp',
    popular: false,
    lat: 34.1986,
    lng: 72.0404,
    aliases: ['mardaan'],
  },
  {
    id: 'abbottabad',
    en: 'Abbottabad',
    ur: 'ایبٹ آباد',
    province: 'kp',
    popular: false,
    lat: 34.1688,
    lng: 73.2215,
    aliases: ['abotabad', 'abottabad', 'abbott abad', 'ایبٹآباد'],
  },
  {
    id: 'mingora',
    en: 'Mingora (Swat)',
    ur: 'مینگورہ (سوات)',
    province: 'kp',
    popular: false,
    lat: 34.7717,
    lng: 72.3602,
    aliases: ['mingora', 'swat', 'mingora swat', 'مینگورہ', 'سوات'],
  },
  {
    id: 'kohat',
    en: 'Kohat',
    ur: 'کوہاٹ',
    province: 'kp',
    popular: false,
    lat: 33.5869,
    lng: 71.4414,
    aliases: ['kohatt'],
  },
  {
    id: 'bannu',
    en: 'Bannu',
    ur: 'بنوں',
    province: 'kp',
    popular: false,
    lat: 32.9861,
    lng: 70.6042,
    aliases: ['banoo', 'banu'],
  },
  {
    id: 'dera_ismail_khan',
    en: 'Dera Ismail Khan',
    ur: 'ڈیرہ اسماعیل خان',
    province: 'kp',
    popular: false,
    lat: 31.8626,
    lng: 70.9019,
    aliases: ['di khan', 'd i khan', 'ڈی آئی خان'],
  },
  {
    id: 'mansehra',
    en: 'Mansehra',
    ur: 'مانسہرہ',
    province: 'kp',
    popular: false,
    lat: 34.3313,
    lng: 73.198,
    aliases: ['mansehraa'],
  },
  {
    id: 'nowshera',
    en: 'Nowshera',
    ur: 'نوشہرہ',
    province: 'kp',
    popular: false,
    lat: 34.0153,
    lng: 71.9747,
    aliases: ['noshera', 'naushera'],
  },
  {
    id: 'charsadda',
    en: 'Charsadda',
    ur: 'چارسدہ',
    province: 'kp',
    popular: false,
    lat: 34.1453,
    lng: 71.7308,
    aliases: ['charsada'],
  },
  {
    id: 'swabi',
    en: 'Swabi',
    ur: 'صوابی',
    province: 'kp',
    popular: false,
    lat: 34.1202,
    lng: 72.4698,
    aliases: ['sawabi', 'سوابی'],
  },
  {
    id: 'haripur',
    en: 'Haripur',
    ur: 'ہری پور',
    province: 'kp',
    popular: false,
    lat: 33.9946,
    lng: 72.9341,
    aliases: ['hari pur', 'ہریپور'],
  },
  {
    id: 'tank',
    en: 'Tank',
    ur: 'ٹانک',
    province: 'kp',
    popular: false,
    lat: 32.2161,
    lng: 70.3895,
    aliases: ['taank'],
  },
  {
    id: 'lakki_marwat',
    en: 'Lakki Marwat',
    ur: 'لکی مروت',
    province: 'kp',
    popular: false,
    lat: 32.6079,
    lng: 70.9114,
    aliases: ['lakki', 'laky marwat'],
  },
  {
    id: 'karak',
    en: 'Karak',
    ur: 'کرک',
    province: 'kp',
    popular: false,
    lat: 33.1163,
    lng: 71.0935,
    aliases: ['karrak'],
  },
  {
    id: 'hangu',
    en: 'Hangu',
    ur: 'ہنگو',
    province: 'kp',
    popular: false,
    lat: 33.5319,
    lng: 71.0595,
    aliases: ['hangoo'],
  },
  {
    id: 'buner',
    en: 'Buner',
    ur: 'بونیر',
    province: 'kp',
    popular: false,
    lat: 34.3943,
    lng: 72.6151,
    aliases: ['daggar', 'bunner'],
  },
  {
    id: 'dir',
    en: 'Dir',
    ur: 'دیر',
    province: 'kp',
    popular: false,
    lat: 35.1977,
    lng: 71.8749,
    aliases: ['lower dir', 'upper dir', 'timergara', 'لوئر دیر', 'اپر دیر'],
  },
  {
    id: 'chitral',
    en: 'Chitral',
    ur: 'چترال',
    province: 'kp',
    popular: false,
    lat: 35.8518,
    lng: 71.7864,
    aliases: ['chatral'],
  },
  {
    id: 'battagram',
    en: 'Battagram',
    ur: 'بٹگرام',
    province: 'kp',
    popular: false,
    lat: 34.6772,
    lng: 73.0233,
    aliases: ['batagram', 'batgram'],
  },
  {
    id: 'landi_kotal',
    en: 'Landi Kotal (Khyber)',
    ur: 'لنڈی کوتل (خیبر)',
    province: 'kp',
    popular: false,
    lat: 34.0988,
    lng: 71.1411,
    aliases: ['landi kotal', 'khyber', 'لنڈی کوتل', 'خیبر'],
  },
  {
    id: 'bajaur',
    en: 'Bajaur',
    ur: 'باجوڑ',
    province: 'kp',
    popular: false,
    lat: 34.7865,
    lng: 71.5249,
    aliases: ['khar', 'bajaour'],
  },

  // ================= BALOCHISTAN (16) =================
  {
    id: 'quetta',
    en: 'Quetta',
    ur: 'کوئٹہ',
    province: 'balochistan',
    popular: true,
    lat: 30.1798,
    lng: 66.975,
    aliases: ['queta', 'kewtta', 'kwetta', 'کوئٹا'],
  },
  {
    id: 'gwadar',
    en: 'Gwadar',
    ur: 'گوادر',
    province: 'balochistan',
    popular: false,
    lat: 25.1264,
    lng: 62.3225,
    aliases: ['gawadar', 'gwader'],
  },
  {
    id: 'khuzdar',
    en: 'Khuzdar',
    ur: 'خضدار',
    province: 'balochistan',
    popular: false,
    lat: 27.8,
    lng: 66.6167,
    aliases: ['khazdar'],
  },
  {
    id: 'turbat',
    en: 'Turbat',
    ur: 'تربت',
    province: 'balochistan',
    popular: false,
    lat: 26.0031,
    lng: 63.0544,
    aliases: ['kech', 'tarbat'],
  },
  {
    id: 'chaman',
    en: 'Chaman',
    ur: 'چمن',
    province: 'balochistan',
    popular: false,
    lat: 30.921,
    lng: 66.4597,
    aliases: ['chaman border'],
  },
  {
    id: 'hub',
    en: 'Hub',
    ur: 'حب',
    province: 'balochistan',
    popular: false,
    lat: 25.0256,
    lng: 66.8962,
    aliases: ['hub chowki', 'lasbela', 'حب چوکی'],
  },
  {
    id: 'sibi',
    en: 'Sibi',
    ur: 'سبی',
    province: 'balochistan',
    popular: false,
    lat: 29.543,
    lng: 67.8773,
    aliases: ['sibbi'],
  },
  {
    id: 'dera_murad_jamali',
    en: 'Dera Murad Jamali',
    ur: 'ڈیرہ مراد جمالی',
    province: 'balochistan',
    popular: false,
    lat: 28.5466,
    lng: 68.2231,
    aliases: ['dm jamali', 'dmj'],
  },
  {
    id: 'zhob',
    en: 'Zhob',
    ur: 'ژوب',
    province: 'balochistan',
    popular: false,
    lat: 31.3417,
    lng: 69.4486,
    aliases: ['zob', 'fort sandeman'],
  },
  {
    id: 'loralai',
    en: 'Loralai',
    ur: 'لورالائی',
    province: 'balochistan',
    popular: false,
    lat: 30.3705,
    lng: 68.5979,
    aliases: ['loralay'],
  },
  {
    id: 'panjgur',
    en: 'Panjgur',
    ur: 'پنجگور',
    province: 'balochistan',
    popular: false,
    lat: 26.9644,
    lng: 64.0903,
    aliases: ['panjgoor'],
  },
  {
    id: 'nasirabad',
    en: 'Nasirabad',
    ur: 'نصیرآباد',
    province: 'balochistan',
    popular: false,
    lat: 28.4525,
    lng: 67.997,
    aliases: ['naseerabad', 'نصیر آباد'],
  },
  {
    id: 'kharan',
    en: 'Kharan',
    ur: 'خاران',
    province: 'balochistan',
    popular: false,
    lat: 28.5833,
    lng: 65.4167,
    aliases: ['kharaan'],
  },
  {
    id: 'kalat',
    en: 'Kalat',
    ur: 'قلات',
    province: 'balochistan',
    popular: false,
    lat: 29.0266,
    lng: 66.5936,
    aliases: ['qalat'],
  },
  {
    id: 'mastung',
    en: 'Mastung',
    ur: 'مستونگ',
    province: 'balochistan',
    popular: false,
    lat: 29.7997,
    lng: 66.8455,
    aliases: ['mastoong'],
  },
  {
    id: 'jaffarabad',
    en: 'Jaffarabad',
    ur: 'جعفرآباد',
    province: 'balochistan',
    popular: false,
    lat: 28.2528,
    lng: 68.1871,
    aliases: ['jafarabad', 'جعفر آباد'],
  },

  // ================= ISLAMABAD CAPITAL TERRITORY (1) =================
  {
    id: 'islamabad',
    en: 'Islamabad',
    ur: 'اسلام آباد',
    province: 'ict',
    popular: true,
    lat: 33.6844,
    lng: 73.0479,
    aliases: ['isb', 'islambad', 'islam abad', 'اسلامآباد'],
  },

  // ================= AZAD JAMMU & KASHMIR (5) =================
  {
    id: 'muzaffarabad',
    en: 'Muzaffarabad',
    ur: 'مظفرآباد',
    province: 'ajk',
    popular: false,
    lat: 34.37,
    lng: 73.4711,
    aliases: ['muzafarabad', 'muzaffar abad', 'مظفر آباد'],
  },
  {
    id: 'mirpur_ajk',
    en: 'Mirpur (AJK)',
    ur: 'میرپور (آزاد کشمیر)',
    province: 'ajk',
    popular: false,
    lat: 33.1484,
    lng: 73.7518,
    aliases: ['mirpur', 'mirpur azad kashmir', 'mirpur ajk', 'میرپور'],
  },
  {
    id: 'kotli',
    en: 'Kotli',
    ur: 'کوٹلی',
    province: 'ajk',
    popular: false,
    lat: 33.5156,
    lng: 73.9019,
    aliases: ['kotly'],
  },
  {
    id: 'rawalakot',
    en: 'Rawalakot',
    ur: 'راولاکوٹ',
    province: 'ajk',
    popular: false,
    lat: 33.8578,
    lng: 73.7604,
    aliases: ['rawala kot', 'poonch'],
  },
  {
    id: 'bagh',
    en: 'Bagh',
    ur: 'باغ',
    province: 'ajk',
    popular: false,
    lat: 33.9803,
    lng: 73.7747,
    aliases: ['bagh ajk'],
  },

  // ================= GILGIT-BALTISTAN (5) =================
  {
    id: 'gilgit',
    en: 'Gilgit',
    ur: 'گلگت',
    province: 'gb',
    popular: false,
    lat: 35.9208,
    lng: 74.3089,
    aliases: ['gilgat'],
  },
  {
    id: 'skardu',
    en: 'Skardu',
    ur: 'سکردو',
    province: 'gb',
    popular: false,
    lat: 35.2971,
    lng: 75.6333,
    aliases: ['skardoo', 'sakardu'],
  },
  {
    id: 'hunza',
    en: 'Hunza',
    ur: 'ہنزہ',
    province: 'gb',
    popular: false,
    lat: 36.3167,
    lng: 74.65,
    aliases: ['karimabad', 'hunza valley'],
  },
  {
    id: 'chilas',
    en: 'Chilas',
    ur: 'چلاس',
    province: 'gb',
    popular: false,
    lat: 35.4206,
    lng: 74.0967,
    aliases: ['diamer', 'chilaas'],
  },
  {
    id: 'ghizer',
    en: 'Ghizer',
    ur: 'غذر',
    province: 'gb',
    popular: false,
    lat: 36.1782,
    lng: 73.7631,
    aliases: ['ghizar', 'gahkuch'],
  },
];

export const POPULAR_CITIES: CityEntry[] = PAKISTAN_CITIES.filter((c) => c.popular);

const PROVINCE_CENTROIDS: Record<ProvinceId, { lat: number; lng: number }> = {
  punjab: { lat: 31.1704, lng: 72.7097 },
  sindh: { lat: 25.8943, lng: 68.5247 },
  kp: { lat: 34.0151, lng: 71.5249 },
  balochistan: { lat: 28.4907, lng: 65.0958 },
  ict: { lat: 33.6844, lng: 73.0479 },
  ajk: { lat: 33.9259, lng: 73.781 },
  gb: { lat: 35.8026, lng: 74.9832 },
};

export function getProvinceMeta(provinceId?: ProvinceId | string | null): ProvinceMeta {
  const found = PROVINCES.find((p) => p.id === provinceId);
  return found || PROVINCES[0];
}

export function getProvinceLabel(provinceId: ProvinceId | string | undefined | null, language: AppLanguage): string {
  const meta = getProvinceMeta(provinceId);
  return language === 'ur' ? meta.ur : meta.en;
}

export function getCitiesByProvince(provinceId: ProvinceId): CityEntry[] {
  return PAKISTAN_CITIES.filter((c) => c.province === provinceId);
}

function normalizeToken(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Urdu diacritics
    .replace(/[().,\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

export function getCityByIdOrName(cityOrId?: string | null, provinceHint?: ProvinceId | string | null): CityEntry | null {
  const q = normalizeToken(cityOrId || '');
  if (!q) return null;

  const candidates = provinceHint
    ? [...PAKISTAN_CITIES.filter((c) => c.province === provinceHint), ...PAKISTAN_CITIES]
    : PAKISTAN_CITIES;

  for (const c of candidates) {
    if (c.id === q || normalizeToken(c.en) === q || normalizeToken(c.ur) === q) {
      return c;
    }
  }
  for (const c of candidates) {
    if (c.aliases.some((alias) => normalizeToken(alias) === q)) {
      return c;
    }
  }
  for (const c of candidates) {
    if (
      normalizeToken(c.en).includes(q) ||
      q.includes(normalizeToken(c.en)) ||
      normalizeToken(c.ur).includes(q) ||
      c.aliases.some((alias) => normalizeToken(alias) === q || (q.length >= 4 && normalizeToken(alias).includes(q)))
    ) {
      return c;
    }
  }
  return null;
}

export function getLocalizedCityName(
  city: string | undefined | null,
  language: AppLanguage,
  provinceHint?: ProvinceId | string | null
): string {
  const raw = (city || '').trim();
  if (!raw) return '';
  const entry = getCityByIdOrName(raw, provinceHint);
  if (entry) return language === 'ur' ? entry.ur : entry.en;
  return raw;
}

export function searchCities(query: string): CityEntry[] {
  const q = normalizeToken(query);
  if (!q) return PAKISTAN_CITIES;

  const exactMatches: CityEntry[] = [];
  const prefixMatches: CityEntry[] = [];
  const containsMatches: CityEntry[] = [];
  const fuzzyMatches: Array<{ city: CityEntry; dist: number }> = [];

  for (const c of PAKISTAN_CITIES) {
    const tokens = [c.id, c.en, c.ur, ...c.aliases].map(normalizeToken);
    if (tokens.some((t) => t === q)) {
      exactMatches.push(c);
    } else if (tokens.some((t) => t.startsWith(q))) {
      prefixMatches.push(c);
    } else if (tokens.some((t) => t.includes(q) || (q.length >= 4 && q.includes(t)))) {
      containsMatches.push(c);
    } else if (q.length >= 3) {
      let bestDist = Infinity;
      for (const tok of tokens) {
        const words = tok.split(' ');
        for (const w of [tok, ...words]) {
          if (Math.abs(w.length - q.length) <= 3) {
            bestDist = Math.min(bestDist, levenshtein(q, w));
          }
        }
      }
      const maxAllowed = q.length <= 4 ? 1 : q.length <= 7 ? 2 : 3;
      if (bestDist <= maxAllowed) {
        fuzzyMatches.push({ city: c, dist: bestDist });
      }
    }
  }

  fuzzyMatches.sort((a, b) => a.dist - b.dist);
  return [
    ...exactMatches,
    ...prefixMatches,
    ...containsMatches,
    ...fuzzyMatches.map((f) => f.city),
  ];
}

export interface SpokenCityResolution {
  city: CityEntry | null;
  confidence: 'exact' | 'fuzzy' | 'none';
  matchedQuery: string;
}

/**
 * Resolves spoken or typed text (Urdu script, English, or Roman Urdu typos)
 * to the closest official Pakistani city entry so the picker/agent can confirm it.
 */
export function resolveCityFromTextOrSpeech(raw: string): SpokenCityResolution {
  const cleaned = normalizeToken(
    (raw || '')
      .replace(/\b(mein|main|se|ka|ki|ke|city|shahar|shehar|in|from|near)\b/gi, ' ')
      .replace(/(?:میں|سے|کا|کی|کے|شہر)/g, ' ')
  );
  if (!cleaned) return { city: null, confidence: 'none', matchedQuery: '' };

  const direct = getCityByIdOrName(cleaned);
  if (direct) {
    const isExactPrimary =
      normalizeToken(direct.en) === cleaned ||
      normalizeToken(direct.ur) === cleaned ||
      direct.id === cleaned;
    return {
      city: direct,
      confidence: isExactPrimary ? 'exact' : 'fuzzy',
      matchedQuery: cleaned,
    };
  }

  // Try matching multi-word phrases and single words inside transcript
  const words = cleaned.split(' ').filter((w) => w.length >= 2);
  const ngrams: string[] = [];
  for (let len = Math.min(3, words.length); len >= 1; len--) {
    for (let i = 0; i <= words.length - len; i++) {
      ngrams.push(words.slice(i, i + len).join(' '));
    }
  }

  for (const ng of ngrams) {
    const exact = getCityByIdOrName(ng);
    if (exact) {
      return { city: exact, confidence: 'fuzzy', matchedQuery: ng };
    }
  }

  const hits = searchCities(cleaned);
  if (hits.length > 0) {
    return { city: hits[0], confidence: 'fuzzy', matchedQuery: cleaned };
  }

  for (const ng of ngrams) {
    if (ng.length >= 3) {
      const subHits = searchCities(ng);
      if (subHits.length > 0) {
        return { city: subHits[0], confidence: 'fuzzy', matchedQuery: ng };
      }
    }
  }

  return { city: null, confidence: 'none', matchedQuery: cleaned };
}

export function normalizeCustomCityName(raw: string): string {
  const clean = (raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  if (!clean) return '';
  // Title-case Latin words while preserving Urdu script untouched
  if (/^[\x00-\x7F\s\-'.()]+$/.test(clean)) {
    return clean
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }
  return clean;
}

export function normalizeCityValue(
  rawCity: string | undefined | null,
  provinceHint?: ProvinceId | string | null,
  customCityHint?: { name?: string; province?: ProvinceId | string; normalizedKey?: string } | null
): {
  city: string;
  cityId: string;
  province: ProvinceId;
  customCity?: { name: string; province: ProvinceId; normalizedKey: string } | null;
} {
  const effectiveProvinceHint = provinceHint || customCityHint?.province;
  const entry = getCityByIdOrName(rawCity, effectiveProvinceHint);
  if (entry) {
    return {
      city: entry.en,
      cityId: entry.id,
      province: entry.province,
      customCity: null,
    };
  }
  const cleanCustom = normalizeCustomCityName(rawCity || customCityHint?.name || '');
  const resolvedProv: ProvinceId = PROVINCES.some((p) => p.id === effectiveProvinceHint)
    ? (effectiveProvinceHint as ProvinceId)
    : 'punjab';
  if (cleanCustom) {
    const normKey =
      customCityHint?.normalizedKey ||
      `${normalizeToken(cleanCustom).replace(/\s+/g, '_')}_${resolvedProv}`;
    return {
      city: cleanCustom,
      cityId: `custom_${normKey.slice(0, 48)}`,
      province: resolvedProv,
      customCity: {
        name: cleanCustom,
        province: resolvedProv,
        normalizedKey: normKey,
      },
    };
  }
  return {
    city: 'Karachi',
    cityId: 'karachi',
    province: 'sindh',
    customCity: null,
  };
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c * 10) / 10;
}

export function getCityCoords(
  city?: string | null,
  province?: ProvinceId | string | null,
  explicitCoords?: { lat: number; lng: number } | null
): { lat: number; lng: number } {
  if (explicitCoords && Number.isFinite(explicitCoords.lat) && Number.isFinite(explicitCoords.lng)) {
    return explicitCoords;
  }
  const entry = getCityByIdOrName(city, province);
  if (entry) return { lat: entry.lat, lng: entry.lng };
  const prov = PROVINCES.some((p) => p.id === province) ? (province as ProvinceId) : 'punjab';
  return PROVINCE_CENTROIDS[prov];
}

export function estimateCityDistanceKm(params: {
  cityA: string;
  provinceA?: ProvinceId | string | null;
  coordsA?: { lat: number; lng: number } | null;
  localityA?: string | null;
  cityB: string;
  provinceB?: ProvinceId | string | null;
  coordsB?: { lat: number; lng: number } | null;
  localityB?: string | null;
}): number {
  const normA = normalizeToken(params.cityA);
  const normB = normalizeToken(params.cityB);
  const sameCity = normA && normB && (normA === normB || getCityByIdOrName(params.cityA, params.provinceA)?.id === getCityByIdOrName(params.cityB, params.provinceB)?.id);

  if (params.coordsA && params.coordsB) {
    return Math.max(0.5, haversineKm(params.coordsA, params.coordsB));
  }

  if (sameCity) {
    const locA = normalizeToken(params.localityA || '');
    const locB = normalizeToken(params.localityB || '');
    if (locA && locB && (locA === locB || locA.includes(locB) || locB.includes(locA))) {
      return 2.0;
    }
    return 7.0;
  }

  const cA = getCityCoords(params.cityA, params.provinceA, params.coordsA);
  const cB = getCityCoords(params.cityB, params.provinceB, params.coordsB);
  return Math.max(12, haversineKm(cA, cB));
}

/** Major high-cost metro cities for market wage calibration */
const METRO_CITY_IDS = new Set(['karachi', 'lahore', 'islamabad', 'rawalpindi', 'faisalabad', 'multan', 'peshawar', 'quetta']);

export function getCityWageMultiplier(city: string, province?: ProvinceId | string | null): number {
  const entry = getCityByIdOrName(city, province);
  if (!entry) return 0.94;
  if (entry.id === 'karachi' || entry.id === 'islamabad') return 1.05;
  if (METRO_CITY_IDS.has(entry.id)) return 1.0;
  return 0.94;
}
