import React, { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { API_URL } from '../../config/env';
import apiClient from '../../services/api/apiClient';

export default function ClinicalImage({ source, onError, ...props }) {
  const uri = source?.uri;
  const [result, setResult] = useState(null);
  const failure = useRef(onError);
  failure.current = onError;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const reader = new FileReader();
    const fail = () => {
      if (signal.aborted) return;
      setResult({ uri, failed: true });
      failure.current?.();
    };
    async function load() {
      const prefix = API_URL.replace(/\/$/, '') + '/imaging/render/';
      if (!uri?.startsWith(prefix)) return fail();
      const suffix = uri.slice(prefix.length);
      if (!/^[a-f\d]{24}\/[^/?#]+(?:\?[^#]*)?$/i.test(suffix)) return fail();
      const filename = decodeURIComponent(suffix.split('?')[0].split('/')[1]);
      if (filename.startsWith('.') || /[\\/]/.test(filename)) return fail();
      const { data } = await apiClient.get('/imaging/render/' + suffix, { signal, responseType: 'blob' });
      if (signal.aborted) return;
      reader.onload = () => {
        if (!signal.aborted) setResult({ uri, data: reader.result });
      };
      reader.onerror = fail;
      reader.readAsDataURL(data);
    }
    load().catch(fail);
    return () => { controller.abort(); if (reader.readyState === 1) reader.abort(); };
  }, [uri]);
  if (result?.uri !== uri || !result?.data) {
    return <View style={props.style}>{result?.failed && <Text style={{ color: '#94A3B8' }}>Unavailable</Text>}</View>;
  }
  return <Image {...props} source={{ uri: result.data }} onError={onError} />;
}
