package com.hallotruck.customer;

import static org.junit.Assert.*;
import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.swipeUp;
import static androidx.test.espresso.matcher.ViewMatchers.isAssignableFrom;
import android.graphics.Bitmap;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.webkit.WebView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class CustomerKeyboardTest {
    private String js(ActivityScenario<MainActivity> scenario, String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        scenario.onActivity(activity -> activity.customerWebView().evaluateJavascript(script, value -> {
            result.set(value); done.countDown();
        }));
        assertTrue("JavaScript response", done.await(5, TimeUnit.SECONDS));
        return result.get();
    }
    private void ready(ActivityScenario<MainActivity> scenario, String condition) throws Exception {
        for (int i=0;i<60;i++) {
            if ("true".equals(js(scenario,condition))) return;
            Thread.sleep(500);
        }
        fail("Customer layout not ready: " + condition);
    }
    private int height(ActivityScenario<MainActivity> scenario) {
        AtomicInteger height = new AtomicInteger();
        scenario.onActivity(activity -> height.set(activity.customerWebView().getHeight()));
        return height.get();
    }
    private int ime(ActivityScenario<MainActivity> scenario) {
        AtomicInteger bottom = new AtomicInteger();
        scenario.onActivity(activity -> {
            var insets = ViewCompat.getRootWindowInsets(activity.getWindow().getDecorView());
            if (insets != null && insets.isVisible(WindowInsetsCompat.Type.ime())) {
                bottom.set(insets.getInsets(WindowInsetsCompat.Type.ime()).bottom);
            }
        });
        return bottom.get();
    }
    private void injectTap(ActivityScenario<MainActivity> scenario, String selector) throws Exception {
        js(scenario,"document.querySelector('"+selector+"').scrollIntoView({block:'center',behavior:'instant'})");
        Thread.sleep(300);
        JSONArray point = new JSONArray(js(scenario,"(()=>{const r=document.querySelector('"+selector+"').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,innerWidth]})()"));
        AtomicReference<float[]> screen = new AtomicReference<>();
        scenario.onActivity(activity -> {
            int[] origin = new int[2];activity.customerWebView().getLocationOnScreen(origin);
            float scale = activity.customerWebView().getWidth()/(float)point.optDouble(2);
            screen.set(new float[]{origin[0]+(float)point.optDouble(0)*scale,origin[1]+(float)point.optDouble(1)*scale});
        });
        long now=SystemClock.uptimeMillis();float[] p=screen.get();
        MotionEvent down=MotionEvent.obtain(now,now,MotionEvent.ACTION_DOWN,p[0],p[1],0);
        MotionEvent up=null;
        try {
            var automation=InstrumentationRegistry.getInstrumentation().getUiAutomation();
            assertTrue("Tap down",automation.injectInputEvent(down,true));
            SystemClock.sleep(80);
            up=MotionEvent.obtain(now,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,p[0],p[1],0);
            assertTrue("Tap up",automation.injectInputEvent(up,true));
        } finally { down.recycle();if(up!=null)up.recycle(); }
    }
    private void tap(ActivityScenario<MainActivity> scenario, String selector) throws Exception {
        // Native layout/IME startup can move a field after the first coordinate sample.
        // Recompute and physically tap again; never substitute JavaScript focus.
        for (int attempt=0;attempt<3;attempt++) {
            injectTap(scenario,selector);
            for (int i=0;i<10;i++) {
                if ("true".equals(js(scenario,"document.activeElement===document.querySelector('"+selector+"')")) && ime(scenario)>0) {
                    Thread.sleep(700);
                    return;
                }
                Thread.sleep(200);
            }
        }
        screenshot("tap-focus-failed");
        fail("Physical input tap did not open the keyboard: " + selector + "; IME=" + ime(scenario)
            + "; DOM=" + js(scenario,"JSON.stringify({active:document.activeElement?.outerHTML,viewport:[innerWidth,innerHeight],visualHeight:visualViewport.height})"));
    }
    private void screenshot(String name) throws Exception {
        var instrumentation=InstrumentationRegistry.getInstrumentation();
        File directory=new File(instrumentation.getTargetContext().getExternalFilesDir(null),"keyboard-smoke");
        assertTrue(directory.isDirectory()||directory.mkdirs());
        Bitmap image=instrumentation.getUiAutomation().takeScreenshot();assertNotNull(image);
        try(FileOutputStream output=new FileOutputStream(new File(directory,name+".png"))) {
            assertTrue(image.compress(Bitmap.CompressFormat.PNG,100,output));
        } finally { image.recycle(); }
    }
    private void checkSingleResize(ActivityScenario<MainActivity> scenario,int originalHeight) throws Exception {
        float density=InstrumentationRegistry.getInstrumentation().getTargetContext().getResources().getDisplayMetrics().density;
        int consumed=originalHeight-height(scenario),keyboard=ime(scenario),tolerance=(int)(96*density);
        assertTrue("Keyboard height was subtracted twice: consumed="+consumed+", IME="+keyboard,
            consumed<=keyboard+tolerance);
        assertTrue("WebView must stay above the keyboard",consumed>=keyboard-tolerance);
        double cssHeight=Double.parseDouble(js(scenario,"document.querySelector('.customer-entry').clientHeight"));
        double width=Double.parseDouble(js(scenario,"innerWidth"));
        AtomicInteger nativeWidth=new AtomicInteger();scenario.onActivity(activity->nativeWidth.set(activity.customerWebView().getWidth()));
        assertTrue("Login scroll surface leaves unused blank WebView space",cssHeight*nativeWidth.get()/width>=height(scenario)-32*density);
        assertEquals("true",js(scenario,"document.documentElement.scrollWidth<=innerWidth"));
    }
    @Test public void loginUsesAvailableSpaceWithEmailAndPinKeyboards() throws Exception {
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)) {
            ready(scenario,"!!document.querySelector('.customer-entry-form input[type=email]')");
            int originalHeight=height(scenario);assertTrue(originalHeight>0);
            screenshot("01-before-keyboard");
            tap(scenario,"input[type=email]");
            screenshot("02-email-keyboard");
            checkSingleResize(scenario,originalHeight);
            js(scenario,"document.querySelector('.customer-entry').scrollTop=0");
            onView(isAssignableFrom(WebView.class)).perform(swipeUp());
            ready(scenario,"document.querySelector('.customer-entry').scrollTop>8");
            tap(scenario,"input[autocomplete=current-password]");
            screenshot("03-pin-keyboard");
            checkSingleResize(scenario,originalHeight);
            js(scenario,"document.querySelector('.customer-entry-primary').scrollIntoView({block:'center',behavior:'instant'})");
            ready(scenario,"(()=>{const r=document.querySelector('.customer-entry-primary').getBoundingClientRect();return r.top>=0&&r.bottom<=visualViewport.height})()");
            screenshot("04-sign-in-reachable");
            scenario.onActivity(activity -> WindowCompat.getInsetsController(activity.getWindow(),activity.customerWebView()).hide(WindowInsetsCompat.Type.ime()));
            for(int i=0;i<30&&ime(scenario)>0;i++)Thread.sleep(300);
            assertEquals("Keyboard can close",0,ime(scenario));
            Thread.sleep(500);
            assertTrue("WebView height restores after the keyboard closes",Math.abs(height(scenario)-originalHeight)<64);
            screenshot("05-keyboard-closed");
        }
    }
}
