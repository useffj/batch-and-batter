import React from 'react';
import {
  localApi,
  localMediaCall,
  localImageTransfer,
  productImage,
} from '../../src/lib/preorder/local-client';
import { createRoot } from 'react-dom/client';
import { IntegratedBakery } from '../../src/components/preorder/integrated-bakery';
import '../../src/app/admin/admin.css';
import '../../src/components/preorder/weekly.css';
import '../../src/components/preorder/integrated.css';
createRoot(document.getElementById('root')!).render(
  <IntegratedBakery
    runtime={{
      api: localApi,
      mediaCall: localMediaCall,
      imageTransfer: localImageTransfer,
      productImage,
      local: true,
    }}
  />,
);
