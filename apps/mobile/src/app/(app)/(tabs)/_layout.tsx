import React from 'react';
import { Navigator, TabRouter } from 'expo-router';
import { StudentTabNavigatorContent } from '@/features/daily-diary/StudentTabPager';

export default function StudentTabsLayout() {
  return (
    <Navigator router={TabRouter}>
      <StudentTabNavigatorContent />
      <Navigator.Screen name="index" />
      <Navigator.Screen name="personalize" />
      <Navigator.Screen name="chatbot" />
      <Navigator.Screen name="messages" />
      <Navigator.Screen name="profile" />
    </Navigator>
  );
}
