export type LanguageCode = 'en' | 'hi';

export interface TranslationDictionary {
  brandName: string;
  tagline: string;
  nav: {
    home: string;
    dashboard: string;
    institution: string;
    departments: string;
    semesters: string;
    students: string;
    courses: string;
    registrations: string;
    faculty: string;
    assistants: string;
    infrastructure: string;
    policies: string;
    scheduling: string;
    timetable: string;
    seating: string;
    duties: string;
    prepGap: string;
    accessibility: string;
    validation: string;
    whatIf: string;
    reports: string;
    settings: string;
    findMySeat: string;
    login: string;
    logout: string;
  };
  landing: {
    eyebrow: string;
    headline: string;
    supporting: string;
    primaryCta: string;
    secondaryCta: string;
    studentPortalCta: string;
    architectureTitle: string;
    impactTitle: string;
    impactDisclaimer: string;
  };
  common: {
    search: string;
    add: string;
    exportCsv: string;
    exportJson: string;
    importData: string;
    save: string;
    cancel: string;
    delete: string;
    confirm: string;
    devSeedBadge: string;
    liveApiBadge: string;
    noRecords: string;
  };
}

export const translations: Record<LanguageCode, TranslationDictionary> = {
  en: {
    brandName: 'ExamSync',
    tagline: 'Engineering fairness. Empowering education.',
    nav: {
      home: 'Overview',
      dashboard: 'Dashboard',
      institution: 'Institution',
      departments: 'Departments',
      semesters: 'Semesters',
      students: 'Students',
      courses: 'Courses',
      registrations: 'Registrations',
      faculty: 'Faculty',
      assistants: 'Teaching Assistants',
      infrastructure: 'Rooms and Infrastructure',
      policies: 'Policies',
      scheduling: 'Schedule Generator',
      timetable: 'Timetable',
      seating: 'Seating Management',
      duties: 'Duty Rosters',
      prepGap: 'Preparation Gap Analyzer',
      accessibility: 'Accessibility Centre',
      validation: 'Validation Centre',
      whatIf: 'What-if Resilience',
      reports: 'Reports',
      settings: 'Settings',
      findMySeat: 'Find My Seat',
      login: 'Sign In',
      logout: 'Sign Out',
    },
    landing: {
      eyebrow: 'INTELLIGENT EXAMINATION INFRASTRUCTURE',
      headline: 'Examinations, engineered with intelligence.',
      supporting:
        'One unified platform to plan examinations, allocate resources, ensure fairness and deliver transparent examination operations.',
      primaryCta: 'Enter ExamSync',
      secondaryCta: 'Explore the platform',
      studentPortalCta: 'Student Seat Lookup',
      architectureTitle: 'Platform Architecture & Capabilities',
      impactTitle: 'Illustrative Scale & Operational Readiness',
      impactDisclaimer:
        'Illustrative sample dataset figures (development seed). Actual institutional outcomes depend on verified campus constraints and live API data.',
    },
    common: {
      search: 'Search records...',
      add: 'Add Record',
      exportCsv: 'Export CSV',
      exportJson: 'Export JSON',
      importData: 'Import CSV / JSON',
      save: 'Save Changes',
      cancel: 'Cancel',
      delete: 'Delete',
      confirm: 'Confirm',
      devSeedBadge: 'Development Seed Mode',
      liveApiBadge: 'Live API Mode',
      noRecords: 'No matching records found.',
    },
  },
  hi: {
    brandName: 'एग्ज़ैमसिंक (ExamSync)',
    tagline: 'निष्पक्षता का निर्माण। शिक्षा का सशक्तिकरण।',
    nav: {
      home: 'अवलोकन',
      dashboard: 'डैशबोर्ड',
      institution: 'संस्थान',
      departments: 'विभाग',
      semesters: 'सेमेस्टर',
      students: 'विद्यार्थी',
      courses: 'पाठ्यक्रम',
      registrations: 'पंजीकरण',
      faculty: 'संकाय',
      assistants: 'शिक्षण सहायक',
      infrastructure: 'कक्ष एवं अवसंरचना',
      policies: 'परीक्षा नीतियां',
      scheduling: 'शेड्यूल जनरेटर',
      timetable: 'समय-सारणी',
      seating: 'बैठक प्रबंधन',
      duties: 'ड्यूटी रोस्टर',
      prepGap: 'तैयारी अंतराल विश्लेषक',
      accessibility: 'सुगम्यता केंद्र',
      validation: 'सत्यापन केंद्र',
      whatIf: 'परिदृश्य लचीलापन',
      reports: 'रिपोर्ट',
      settings: 'सेटिंग्स',
      findMySeat: 'मेरी सीट खोजें',
      login: 'साइन इन',
      logout: 'साइन आउट',
    },
    landing: {
      eyebrow: 'बौद्धिक परीक्षा अवसंरचना',
      headline: 'परीक्षा प्रणाली, बुद्धिमत्ता से सुसज्जित।',
      supporting:
        'परीक्षाओं की योजना बनाने, संसाधनों के आवंटन, निष्पक्षता सुनिश्चित करने और पारदर्शी परीक्षा संचालन के लिए एक एकीकृत मंच।',
      primaryCta: 'ExamSync में प्रवेश करें',
      secondaryCta: 'मंच का अन्वेषण करें',
      studentPortalCta: 'विद्यार्थी सीट खोजें',
      architectureTitle: 'मंच की संरचना एवं क्षमताएं',
      impactTitle: 'नमूना परिचालन पैमाना एवं तैयारी',
      impactDisclaimer:
        'प्रदर्शित आंकड़े केवल विकास नमूना डेटासेट पर आधारित हैं। वास्तविक परिणाम सत्यापित संस्थान डेटा पर निर्भर करते हैं।',
    },
    common: {
      search: 'रिकॉर्ड खोजें...',
      add: 'नया रिकॉर्ड जोड़ें',
      exportCsv: 'CSV निर्यात',
      exportJson: 'JSON निर्यात',
      importData: 'CSV / JSON आयात',
      save: 'सहेजें',
      cancel: 'रद्द करें',
      delete: 'हटाएं',
      confirm: 'पुष्टि करें',
      devSeedBadge: 'विकास नमूना डेटा मोड',
      liveApiBadge: 'लाइव API मोड',
      noRecords: 'कोई मिलता-जुलता रिकॉर्ड नहीं मिला।',
    },
  },
};
