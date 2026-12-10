var SVGNS = 'http://www.w3.org/2000/svg';
var MAP_W = 1000;
var MAP_H = 600;
var PROJECT_IDS = ['sj', 'spl', 'fd', 'bclr', 'nlp', 'ih', 'hk', 'nsort', 'sd', 'bd', 'fc'];

var MAP_META = {
  sj: { label: 'Stream Joins', type: 'project', jump: 'sj', note: 'MESHJOIN on paper → code' },
  spl: { label: 'Portfolio Labs', type: 'project', jump: 'spl', note: 'smart + robust notebooks' },
  fd: { label: 'Fraud Detection', type: 'project', jump: 'fd', note: 'imbalanced data lesson' },
  bclr: { label: 'Breast Cancer LR', type: 'project', jump: 'bclr', note: 'interpretable baseline' },
  nlp: { label: 'Sentiment Analysis', type: 'project', jump: 'nlp', note: 'classical NLP still useful' },
  ih: { label: 'InstaHealth', type: 'project', jump: 'ih', note: 'EDA into a dashboard' },
  hk: { label: 'Hamara Kisaan', type: 'project', jump: 'hk', note: 'probably my most meaningful project' },
  nsort: { label: 'AI Email Sorter', type: 'project', jump: 'nsort', note: 'first n8n project that actually worked' },
  sd: { label: 'Self-Driving Car', type: 'project', jump: 'sd', note: 'my first robotics project' },
  bd: { label: 'Bulk Downloader', type: 'project', jump: 'bd' },
  fc: { label: 'FAST Cafe', type: 'project', jump: 'fc' },
  python: { label: 'Python', type: 'skill' },
  sql: { label: 'SQL', type: 'skill' },
  warehouse: { label: 'Warehousing', type: 'skill' },
  quant: { label: 'Quant Finance', type: 'skill' },
  shrinkage: { label: 'Cov. Shrinkage', type: 'skill' },
  sklearn: { label: 'scikit-learn', type: 'skill' },
  smote: { label: 'SMOTE', type: 'skill' },
  tfidf: { label: 'TF-IDF', type: 'skill' },
  backtest: { label: 'Backtesting', type: 'skill' },
  tensorflow: { label: 'TensorFlow', type: 'skill' },
  cvision: { label: 'Computer Vision', type: 'skill' },
  flask: { label: 'Flask', type: 'skill' },
  mysql: { label: 'MySQL', type: 'skill' },
  react: { label: 'React', type: 'skill' },
  openai: { label: 'OpenAI', type: 'skill' },
  n8n: { label: 'n8n', type: 'skill' },
  esp32: { label: 'ESP32', type: 'skill' },
  mqtt: { label: 'MQTT', type: 'skill' },
  javascript: { label: 'JavaScript', type: 'skill' },
  chromeapi: { label: 'Chrome API', type: 'skill' }
};

/* Node positions are computed dynamically in map.js from MAP_LINKS / MAP_META. */

var MAP_LINKS = [
  ['sj', 'python'], ['sj', 'sql'], ['sj', 'warehouse'],
  ['spl', 'python'], ['spl', 'backtest'], ['spl', 'quant'], ['spl', 'shrinkage'],
  ['fd', 'sklearn'], ['fd', 'smote'], ['fd', 'python'],
  ['bclr', 'sklearn'], ['bclr', 'python'],
  ['nlp', 'tfidf'], ['nlp', 'sklearn'], ['nlp', 'python'],
  ['ih', 'flask'], ['ih', 'mysql'], ['ih', 'python'], ['ih', 'sql'],
  ['hk', 'tensorflow'], ['hk', 'cvision'], ['hk', 'flask'], ['hk', 'react'], ['hk', 'mysql'],
  ['nsort', 'n8n'], ['nsort', 'openai'],
  ['sd', 'python'], ['sd', 'esp32'], ['sd', 'mqtt'], ['sd', 'cvision'],
  ['bd', 'javascript'], ['bd', 'chromeapi'],
  ['fc', 'javascript']
];
