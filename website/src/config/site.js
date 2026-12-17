export const siteConfig = {
  name: 'Laxika Enterprises',
  tagline: 'Driving Business Forward',
  url: import.meta.env.VITE_WEBSITE_URL || 'https://laxikaenterprises.com.np',
  appUrl: import.meta.env.VITE_APP_URL || 'https://app.laxikaenterprises.com.np',
  apiUrl: import.meta.env.VITE_API_URL || 'https://laxikaent.onrender.com/api/v1',
  contact: {
    email: 'contact@bussinesssarthi.com',
    phone: '+977-9800000000',
    address: 'Koteshwor-32, Kathmandu, Nepal',
  },
  links: {
    login: `${import.meta.env.VITE_APP_URL || 'https://app.bussinesssarthi.com'}/login`,
    register: `${import.meta.env.VITE_APP_URL || 'https://app.bussinesssarthi.com'}/register`,
    facebook: '#',
    twitter: '#',
    linkedin: '#',
  },
};
