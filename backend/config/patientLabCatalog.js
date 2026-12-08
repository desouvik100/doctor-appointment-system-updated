  const defaultTests = [
    { _id: '1', name: 'Complete Blood Count (CBC)', price: 299, originalPrice: 450, discount: 33, icon: '🩸', category: 'blood' },
   { _id: '2', name: 'Thyroid Profile (T3, T4, TSH)', price: 499, originalPrice: 800, discount: 38, icon: '🦋', category: 'hormone' },
    { _id: '3', name: 'Lipid Profile', price: 399, originalPrice: 600, discount: 33, icon: '❤️', category: 'heart' },
    { _id: '4', name: 'Liver Function Test (LFT)', price: 449, originalPrice: 700, discount: 36, icon: '🫁', category: 'organ' },
    { _id: '5', name: 'Kidney Function Test (KFT)', price: 399, originalPrice: 650, discount: 39, icon: '🫘', category: 'organ' },
   { _id: '6', name: 'HbA1c (Diabetes)', price: 349, originalPrice: 500, discount: 30, icon: '🍬', category: 'diabetes' },
    { _id: '7', name: 'Vitamin D Test', price: 599, originalPrice: 900, discount: 33, icon: '☀️', category: 'vitamin' },
    { _id: '8', name: 'Vitamin B12 Test', price: 449, originalPrice: 700, discount: 36, icon: '💊', category: 'vitamin' },
  ];

  const defaultPackages = [
    {
      _id: 'basic',
      name: 'Basic Health Checkup',
      tests: 45,
      price: 999,
      originalPrice: 2500,
      discount: 60,
      includes: ['CBC', 'Lipid Profile', 'Liver Function', 'Kidney Function', 'Thyroid'],
      popular: true,
    },
   {
      _id: 'comprehensive',
      name: 'Comprehensive Health Package',
      tests: 78,
      price: 1999,
      originalPrice: 5000,
      discount: 60,
      includes: ['All Basic Tests', 'Vitamin Panel', 'Hormone Tests', 'Cancer Markers'],
      popular: false,
    },
   {
      _id: 'senior',
      name: 'Senior Citizen Package',
      tests: 92,
      price: 2499,
      originalPrice: 6500,
      discount: 62,
      includes: ['Full Body Checkup', 'Heart Health', 'Bone Health', 'Eye & Ear Tests'],
      popular: false,
    },
  ];


module.exports = { tests: defaultTests, packages: defaultPackages };
