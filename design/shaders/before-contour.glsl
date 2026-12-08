precision highp float;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),u.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<5;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v;}
float price(float x,float t){return 0.5+0.11*sin(x*4.3+t*0.21+1.3)+0.06*sin(x*9.7-t*0.13+0.4)+0.07*(vnoise(vec2(x*18.0+t*0.4,3.1))-0.5)+0.024*(vnoise(vec2(x*70.0+t,7.7))-0.5);}
/**
 * @resolution
 */
uniform vec2 u_resolution;
/**
 * @time
 */
uniform float u_time;
/**
 * @label Paper
 * @color
 * @default #ECEBE7
 */
uniform vec3 u_paper;
/**
 * @label Contour ink
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label High tint
 * @color
 * @default #4E7A5D
 */
uniform vec3 u_up;
/**
 * @label Low tint
 * @color
 * @default #B5654A
 */
uniform vec3 u_down;
/**
 * @label Scale
 * @default 1.5
 * @range 0.5, 6
 */
uniform float u_scale;
/**
 * @label Line density
 * @default 30
 * @range 6, 40
 */
uniform float u_lines;
/**
 * @label Grain
 * @default 0.05
 * @range 0, 0.2
 */
uniform float u_grain;
/**
 * @label Speed
 * @default 1
 * @range 0, 4
 */
uniform float u_speed;

float sm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<3;i++){v+=a*vnoise(p);p=p*1.97+vec2(17.1,9.2);a*=0.5;}return v/0.875;}
float h(vec2 p,float t){vec2 w=vec2(sm(p*0.7+vec2(0.0,t*0.02)),sm(p*0.7+vec2(5.2,1.3)-t*0.015));return sm(p+0.9*w);}
void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;float t=u_time*u_speed;
vec2 q=px/R.y*u_scale;float ep=0.002;
float h0=h(q,t);float hx=h(q+vec2(ep,0.0),t);float hy=h(q+vec2(0.0,ep),t);
vec2 gr=vec2(hx-h0,hy-h0)/ep*u_scale/R.y;
float f=(h0+0.015*sin(t*0.35))*u_lines;
float k=floor(f+0.5);
float dist=abs(fract(f-0.5)-0.5)/max(length(gr)*u_lines,1e-5);
float major=1.0-step(0.5,abs(mod(k,5.0)));
float w=mix(0.35,0.8,major);float a=mix(0.38,0.78,major);
vec3 c=u_paper*(0.965+0.06*h0);
c=mix(c,u_up,0.2*smoothstep(0.46,0.66,h0));
c=mix(c,u_down,0.11*(1.0-smoothstep(0.28,0.45,h0)));
c=mix(c,u_ink,a*(1.0-smoothstep(w,w+1.0,dist)));
float fib=vnoise(px*vec2(0.08,0.6));
c+=(hash(px)-0.5)*u_grain+(fib-0.5)*0.012;
gl_FragColor=vec4(c,1.0);
}