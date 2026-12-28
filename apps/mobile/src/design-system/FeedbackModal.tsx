import React from 'react';
import { Modal as NativeModal, type ModalProps } from 'react-native';
import { useMotion } from './feedback';

export function Modal(props: ModalProps) {
  const motion = useMotion();
  return <NativeModal {...props} animationType={motion ? props.animationType : 'none'} />;
}
