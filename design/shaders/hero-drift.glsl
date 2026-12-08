  precision highp float;
/** @resolution */
uniform vec2 u_resolution;
/** @time */
uniform float u_time;
/** @label Content */
uniform sampler2D u_content;
/**
 * @label Zoom amount
 * @default 0.05
 * @range 0, 0.2
 */
uniform float u_zoom;
/**
 * @label Grain
 * @default 0.035
 * @range 0, 0.15
 */
uniform float u_grain;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
  vec2 uv=gl_FragCoord.xy/u_resolution;
  float t=u_time*0.06;
  float z=1.0-u_zoom*(0.5+0.5*sin(t));
  vec2 c=vec2(0.5+0.015*sin(t*0.7),0.5+0.01*cos(t*0.9));
  vec2 suv=(uv-c)*z+c;
  vec4 col=texture2D(u_content,suv);
  float light=0.06*exp(-pow((uv.x-(0.5+0.35*sin(t*0.8)))*2.2,2.0))*smoothstep(0.2,1.0,uv.y);
  col.rgb+=light*col.a;
  float g=(hash(gl_FragCoord.xy+floor(u_time*24.0))-0.5)*u_grain;
  col.rgb+=g*col.a;
  gl_FragColor=col;
}