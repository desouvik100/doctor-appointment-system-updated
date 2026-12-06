

import React from 'react';
import { useUser } from '../context/UserContext';
import BottomTabNavigator from './BottomTabNavigator';
import DoctorTabNavigator from './DoctorTabNavigator';
import StaffTabNavigator from './StaffTabNavigator';
import AdminTabNavigator from './AdminTabNavigator';

const RoleBasedNavigator = () => {
  const { user } = useUser();
  const role = user?.role || user?.userType || 'patient';
  
  switch (role.toLowerCase()) {
    case 'doctor':
     return <DoctorTabNavigator />;
    
    case 'staff':
    case 'receptionist':
    case 'clinic':
   case 'nurse':
    case 'pharmacy':
    case 'lab':
      return <StaffTabNavigator />;
    
    case 'admin':
    case 'superadmin':
      return <AdminTabNavigator />;
    
    case 'patient':
    default:
      return <BottomTabNavigator />;
  }
};

export default RoleBasedNavigator;
