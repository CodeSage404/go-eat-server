export type MainOutletType = 
  | 'Restaurant' 
  | 'Smokey Wheel' 
  | 'Signature Chef'
  | 'Grocery' 
  | 'Specialty Store' 
  | 'Convenience'
  | 'Health & Wellness' // Maintained for backwards compatibility
  | 'Lifestyle';        // Maintained for backwards compatibility

export interface OutletCategory {
  name: string;
  description?: string;
  subcategories?: string[];
}

export interface OutletConfig {
  id: MainOutletType;
  title: MainOutletType;
  description: string;
  /**
   * @deprecated Menu sections are no longer preset. Partners type their own
   * categories and items. Kept optional only for backwards compatibility with
   * older clients reading this payload.
   */
  categories?: OutletCategory[];
  onboardingRequirements: {
    identity: string[];
    business: string[];
    compliance: string[];
    photos: string[];
    menuOrProducts: string[];
  };
}

const BASE_REQUIREMENTS = {
  identity: ['NIN Verification', 'Owner Full Name', 'Date of Birth', 'Phone Number', 'Email Address', 'Residential Address', 'Selfie Verification'],
  business: ['Business Name', 'Trading Name', 'Business Category', 'Business Address', 'State', 'City', 'Country', 'GPS Pin', 'Business Phone Number', 'Business Email', 'Opening Hours', 'Bank Account Details (BVN & Automatic Name Match)', 'VAT/Tax Number (Optional)'],
};

export const MAIN_OUTLETS: Record<string, OutletConfig> = {
  'Restaurant': {
    id: 'Restaurant',
    title: 'Restaurant',
    description: 'Delicious meals from top restaurants near you.',
    onboardingRequirements: {
      ...BASE_REQUIREMENTS,
      compliance: ['Food Licence (Mandatory for Restaurant)', 'Government Health & Safety Certificate'],
      photos: ['Store Logo', 'Banner Image', 'Kitchen Area', 'Food Preparation Area'],
      menuOrProducts: ['Menu Categories', 'Food Photos', 'Prices'],
    },
  },
  'Smokey Wheel': {
    id: 'Smokey Wheel',
    title: 'Smokey Wheel',
    description: 'Authentic Nigerian street food from trusted vendors.',
    onboardingRequirements: {
      ...BASE_REQUIREMENTS,
      compliance: ['Food Licence (Mandatory for Street Vendors)'],
      photos: ['Store Logo', 'Banner Image', 'Cooking Area'],
      menuOrProducts: ['Street Food Categories', 'Food Images', 'Prices'],
    },
  },
  'Signature Chef': {
    id: 'Signature Chef',
    title: 'Signature Chef',
    description: 'Home chefs and independent culinary creators offering authentic, freshly prepared meals.',
    onboardingRequirements: {
      ...BASE_REQUIREMENTS,
      compliance: ['Food Hygiene & Safety Certificate (Home Chef)'],
      photos: ['Chef Logo / Portrait', 'Banner Image', 'Home Kitchen Area'],
      menuOrProducts: ['Signature Dishes', 'Meal Images', 'Prices'],
    },
  },
  'Grocery': {
    id: 'Grocery',
    title: 'Grocery',
    description: 'Groceries and essentials delivered to your door.',
    onboardingRequirements: {
      ...BASE_REQUIREMENTS,
      compliance: [], // Food Licence exempt for standard grocery
      photos: ['Store Logo', 'Banner Image', 'Shop Front', 'Interior'],
      menuOrProducts: ['Product Images', 'Prices'],
    },
  },
  'Specialty Store': {
    id: 'Specialty Store',
    title: 'Specialty Store',
    description: 'Unique specialty shops delivering exactly what you need.',
    onboardingRequirements: {
      ...BASE_REQUIREMENTS,
      compliance: [], // Licence optional depending on subcategory (e.g., Pharmacy permit)
      photos: ['Store Logo', 'Banner Image', 'Shop Front'],
      menuOrProducts: ['Product Images', 'Prices'],
    },
  },
  'Convenience': {
    id: 'Convenience',
    title: 'Convenience',
    description: 'Everyday essentials and quick picks, delivered fast.',
    onboardingRequirements: {
      ...BASE_REQUIREMENTS,
      compliance: [],
      photos: ['Store Logo', 'Banner Image', 'Shop Front'],
      menuOrProducts: ['Product Images', 'Prices'],
    },
  },
};

export const MAIN_OUTLETS_ARRAY: OutletConfig[] = [
  MAIN_OUTLETS['Restaurant'],
  MAIN_OUTLETS['Smokey Wheel'],
  MAIN_OUTLETS['Signature Chef'],
  MAIN_OUTLETS['Grocery'],
  MAIN_OUTLETS['Specialty Store'],
  MAIN_OUTLETS['Convenience'],
];
