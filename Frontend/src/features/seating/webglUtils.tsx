import React, { useEffect } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AlertTriangle } from 'lucide-react';
import { Button } from '../../components/ui/Button';

let cachedSoftwareGl: boolean | null = null;
let cachedWebGlAvailable: boolean | null = null;

export function hasWebGLSupport(): boolean {
  if (cachedWebGlAvailable !== null) return cachedWebGlAvailable;
  if (typeof document === 'undefined') {
    cachedWebGlAvailable = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    cachedWebGlAvailable = Boolean(gl);
    return cachedWebGlAvailable;
  } catch {
    cachedWebGlAvailable = false;
    return false;
  }
}

export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  if (typeof document === 'undefined') {
    cachedSoftwareGl = true;
    return true;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) {
      cachedSoftwareGl = false;
      return false;
    }
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer);
    return cachedSoftwareGl;
  } catch {
    cachedSoftwareGl = true;
    return true;
  }
}

/**
 * Generates a procedural RoomEnvironment via PMREMGenerator with zero external HDR asset fetches.
 */
export function SceneEnvironment() {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = new RoomEnvironment();
    const rt = pmrem.fromScene(env, 0.04);
    const prevEnv = scene.environment;
    scene.environment = rt.texture;

    return () => {
      scene.environment = prevEnv;
      rt.dispose();
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);

  return null;
}

interface WebGLErrorBoundaryProps {
  children: React.ReactNode;
  onFallbackTo2D: () => void;
  title?: string;
}

interface WebGLErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class WebGLErrorBoundary extends React.Component<
  WebGLErrorBoundaryProps,
  WebGLErrorBoundaryState
> {
  constructor(props: WebGLErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): WebGLErrorBoundaryState {
    return { hasError: true, message: error.message || 'WebGL context unavailable.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="border border-[#E2E8F0] rounded-lg bg-[#F8FAFC] p-8 text-center space-y-3">
          <AlertTriangle className="w-7 h-7 text-[#F28C28] mx-auto" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#0B2545]">
            {this.props.title ?? '3D Hardware Acceleration Unavailable'}
          </h3>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            {this.state.message} Switch to the accessible 2D SVG Seating Grid for full seat inspection and editing.
          </p>
          <Button type="button" variant="primary" size="sm" onClick={this.props.onFallbackTo2D}>
            Open 2D Accessible Seating Grid
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
