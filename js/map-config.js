var SVGNS = 'http://www.w3.org/2000/svg';
var MAP_W = 1000;
var MAP_H = 600;
var PROJECT_IDS = ['spl', 'fd', 'bclr', 'nlp', 'ih', 'hk', 'nsort', 'sd', 'bd', 'fc'];

var MAP_META = {
  spl: { label: 'Smart Portfolio Lab', type: 'project', jump: 'spl', note: 'risk vs return, for real' },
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

var MAP_LAYOUT = {
  spl: { x: 170, y: 120 },
  fd: { x: 430, y: 95 },
  bclr: { x: 690, y: 130 },
  nlp: { x: 900, y: 210 },
  ih: { x: 150, y: 310 },
  hk: { x: 390, y: 300 },
  nsort: { x: 640, y: 340 },
  sd: { x: 880, y: 370 },
  bd: { x: 250, y: 500 },
  fc: { x: 560, y: 520 },
  python: { x: 290, y: 160 },
  sklearn: { x: 540, y: 150 },
  smote: { x: 470, y: 200 },
  tfidf: { x: 800, y: 160 },
  backtest: { x: 90, y: 190 },
  tensorflow: { x: 320, y: 250 },
  cvision: { x: 760, y: 280 },
  flask: { x: 220, y: 370 },
  mysql: { x: 470, y: 380 },
  react: { x: 360, y: 360 },
  openai: { x: 580, y: 280 },
  n8n: { x: 700, y: 400 },
  esp32: { x: 920, y: 450 },
  mqtt: { x: 820, y: 440 },
  javascript: { x: 420, y: 500 },
  chromeapi: { x: 180, y: 460 }
};

var MAP_LINKS = [
  ['spl', 'python'], ['spl', 'backtest'],
  ['fd', 'sklearn'], ['fd', 'smote'], ['fd', 'python'],
  ['bclr', 'sklearn'], ['bclr', 'python'],
  ['nlp', 'tfidf'], ['nlp', 'sklearn'], ['nlp', 'python'],
  ['ih', 'flask'], ['ih', 'mysql'], ['ih', 'python'],
  ['hk', 'tensorflow'], ['hk', 'cvision'], ['hk', 'flask'], ['hk', 'react'], ['hk', 'mysql'],
  ['nsort', 'n8n'], ['nsort', 'openai'],
  ['sd', 'python'], ['sd', 'esp32'], ['sd', 'mqtt'], ['sd', 'cvision'],
  ['bd', 'javascript'], ['bd', 'chromeapi'],
  ['fc', 'javascript']
];
